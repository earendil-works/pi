// The composer in Chromium (`composer.tsx`, `session-composer.tsx`, `send-menu.tsx`, `draft.ts`; the probe's
// page, `transcript-page.tsx`): Send steers and Send's menu sends either way, none with nothing written, nor where
// no session is (a touch screen's: no keys on its items); refused sends come back in the order sent, before what was
// written since, also when answered out of order, and across an edit between them (an emoji keeping its place, an edit
// of a refused send making it the person's text); a send the feed's schema refuses comes back with its reason;
// `@` suggests the session's people and a pick is sent as @name; an answer's Quote
// quotes a short answer into the text, a long one as a chip; a placing view's fill replaces the draft, also one asked
// before the field shows; Stop takes Send's place while the agent works and the field is empty, and Escape stops only
// then (a space written is not empty); the reader's own queued messages taken back (Cancel, Edit putting it back in the
// composer), none for another's; a guest with Read alone has no composer, a writer has, and not before the session's
// agent thing is held; `/compact [instructions]` compacts for a reader with Configure (the `/` list offering it),
// nothing sent, its feed kept held while it is out (leaving the session and the linger cut nothing, nothing comes
// back), and without Configure is a message as typed, the list silent; a compaction's Cancel gives the focus back to
// the field unless the reader moved it meanwhile, and a refused one says why above the field, the focus staying on
// Cancel. Enter, Alt+Enter, an input method, the caret after a real press, the focus, the model picker and a real run
// (an abort stopping it, the queue running on) and a draft across a reload stay in the full app: `composer.test.ts` (ERNDL-1768).

// roam-test: plugins test/plugins/transcript-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, until, withTicks } from "@earendil-works/pi-roam/v1";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { AgentConversation, AgentKind, ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import { ids, PHONE, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { Menu, navigate, useHeld, useMe } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useRef } from "react";
import { asAgent } from "../../../test/component-world.node.ts";
import { heldProbe } from "../../../test/held-probe.ts";
import { ProbeProvider } from "../../../test/plugins/transcript-probe/contract.ts";
import { gone, present } from "../../../test/world-page.tsx";
import { SessionComposer, type SessionComposerHandle } from "../contract.web.ts";
import { transcriptPage } from "./transcript-page.tsx";

/** Deploy fix with Anna in its people. A reader with Configure gets a model whose replies the case releases. */
async function composer(options: { phone?: true; as?: "editor" | "participant" | "viewer" } = {}) {
	const world = await transcriptPage(
		{ name: "Deploy fix", as: options.as ?? "participant", ...(options.phone ? { viewport: PHONE } : {}) },
		async ({ role, thing }, session) => {
			await role(session, options.as ?? "participant");
			if (options.as === "editor") {
				const provider = await thing(ProbeProvider, "Probe models", session);
				await asAgent(session, "setModel", {
					model: { provider: ids.thing(provider, ModelProvider), model: ids.model("m1"), thinking: "off" },
				});
				await asAgent(session, "setCompaction", {
					conversation: ROOT_CONVERSATION,
					compaction: { keepRecentTokens: 1 },
				});
			}
			return {};
		},
	);
	return {
		...world,
		feed: async () =>
			withTicks(
				await world.page.host.get(
					AgentConversation,
					{ session: world.session, conversation: ROOT_CONVERSATION },
					context,
				),
				"send",
				"stop",
			)!,
		calls: (method: string): unknown[] =>
			world.page.calls.log.filter((call) => call.method === method).map((call) => call.args[0]),
		type: async (text: string) => {
			const message = await present("[data-message]");
			if (message.contains(document.activeElement)) await world.page.user.keyboard(text);
			else await world.page.user.type(message, text);
			await waitFor(() => assert.ok(field().includes(text), `the field holds ${text}`));
		},
		paste: async (text: string) => {
			const message = await present("[data-message]");
			if (!message.contains(document.activeElement)) await world.page.user.click(message);
			const before = field();
			await navigator.clipboard.writeText(text);
			await world.page.user.keyboard("{Control>}v{/Control}");
			await waitFor(() => assert.ok(field() === before + text, "the field holds the paste"));
		},
		send: async () => {
			const button = await present("[data-composer-send]");
			await waitFor(() => assert.equal((button as HTMLButtonElement).disabled, false, "Send takes a press"));
			await world.page.user.click(button);
		},
	};
}

/** The probe's page, after the reader and the session's holds arrive. */
async function opened(query: string, options?: Parameters<typeof composer>[0]) {
	const w = await composer(options);
	if (query !== "") history.replaceState(history.state, "", `/probe?session=${w.session}${query}`);
	w.show();
	await w.page.loaded();
	return w;
}

/** Hold only the session's agent thing back: take the other holds first so their replies don't wait behind it. */
async function waiting() {
	const w = await composer();
	w.page.render(<HeldMark session={w.session} />);
	await present("[data-held-mark]");
	await w.page.loaded();
	// The list that finds the agent thing names its kind too. Only the hold of the thing names its id.
	const agent = (await w.page.things.placesIn(w.session)).find((row) => row.kind === AgentKind.name)!;
	w.page.frames.gate(agent.thing);
	return {
		...w,
		blocked: () =>
			waitFor(() =>
				assert.ok(
					w.page.frames.held().some((f) => f.kind === "hold" && f.contract === AgentKind.contract.name),
					"the agent hold waiting",
				),
			),
	};
}

/** The composer's text, a line for each of its paragraphs. */
function field(): string {
	const message = document.querySelector<HTMLElement>("[data-message]");
	if (message === null) return "";
	const blocks = [...message.children].filter((block) => block.tagName === "P" || block.tagName === "DIV");
	return (blocks.length === 0 ? [message] : blocks)
		.map((block) => block.textContent ?? "")
		.join("\n")
		.replaceAll("\u200b", "")
		.replaceAll("\u00a0", " ");
}

/** The trigger has no box of its own. Right press over Send, even disabled (which `click` waits out). */
async function rightClickSend(w: Awaited<ReturnType<typeof composer>>) {
	const button = await present("[data-composer-send]");
	const { mouse } = w.page.user;
	await mouse.move(button);
	await mouse.down("right");
	await mouse.up();
}

/** The controlled composer's send of `text` once made: how it went (`window.sentAs`). */
function sentAs(text: string): Promise<string> {
	return waitFor(() => {
		const how = window.sentAs?.[text];
		assert.ok(how !== undefined, `${text} sent`);
		return how;
	});
}

/** Waits until the controlled composer's send of `text` is out, to be answered (`window.answerSend`). */
function out(text: string): Promise<unknown> {
	return waitFor(() => assert.ok(window.answerSend?.[text] !== undefined, `${text} out`));
}

describe("the composer", () => {
	// The desktop's run, with Enter and Alt+Enter, stays in the full app.
	it("Send steers; Send's menu sends either way, none with nothing written, no keys on a touch screen (phone)", async () => {
		const w = await opened("&controlled=1", { phone: true });
		await w.type("pressed");
		await w.send();
		assert.equal(await sentAs("pressed"), "steer", "Send steers");
		await waitFor(() => assert.equal(field().trim(), "", "the field emptied"));
		await rightClickSend(w);
		await new Promise((frame) => requestAnimationFrame(frame));
		assert.ok(document.querySelector("[data-composer-send-menu]") === null, "no menu with nothing written");
		for (const [text, item] of [
			["queued", "followUp"],
			["steered", "steer"],
		] as const) {
			await w.type(text);
			await rightClickSend(w);
			const pick = await present(`[data-composer-send-menu][data-open] [data-composer-send-as="${item}"]`);
			assert.equal(
				document.querySelectorAll("[data-composer-send-menu] kbd kbd").length,
				0,
				"no keys on a touch screen's items",
			);
			await w.page.user.click(pick);
			assert.equal(await sentAs(text), item, `the menu's ${item}`);
			await waitFor(() =>
				assert.ok(document.querySelector("[data-composer-send-menu]") === null, "the menu closed"),
			);
			await waitFor(() => assert.equal(field().trim(), "", "the field emptied"));
		}
	});

	it("no Send menu where no session is: nothing works there to steer", async () => {
		const w = await opened("&controlled=1&noSession=1");
		await w.type("first message");
		await rightClickSend(w);
		// A menu opens in the event's own handling: a frame later it would be there.
		await new Promise((frame) => requestAnimationFrame(frame));
		assert.ok(document.querySelector("[data-composer-send-menu]") === null, "no menu where no session is");
	});

	// Astra, round 2 (must 3): two refused sends came back in the reverse order.
	it("refused sends come back in the order they were sent, before what was written since", async () => {
		const w = await opened("&controlled=1");
		for (const text of ["first send", "second send"]) {
			await w.type(text);
			await w.send();
			await out(text);
		}
		await w.type("third unsent");
		window.answerSend["first send"]!(true);
		window.answerSend["second send"]!(true);
		await waitFor(() =>
			assert.match(field(), /first send\s+second send\s+third unsent/, "the refusals back in the order sent"),
		);
	});

	// Astra, round 2 recheck (item 3): refusals answered out of order came back in the order they were answered.
	it("refused sends come back in the order sent, also when answered out of order", async () => {
		const w = await opened("&controlled=1");
		for (const text of ["ONE", "TWO"]) {
			await w.type(text);
			await w.send();
			await out(text);
		}
		await w.type("THREE");
		window.answerSend.TWO!(true);
		await waitFor(() => assert.ok(field().includes("TWO"), "TWO back"));
		window.answerSend.ONE!(true);
		await waitFor(() => assert.ok(field().includes("ONE"), "ONE back"));
		assert.equal(field().trim(), "ONE\nTWO\nTHREE", "the refusals back in the order sent");
	});

	it("Stop while the agent works and the field is empty", async () => {
		const w = await opened("");
		await present("[data-composer] [data-message]");
		await (await w.probe()).busy({ on: true }, context);
		// Working, the field empty: Stop in Send's place.
		await present("[data-composer-stop]");
		assert.ok(document.querySelector("[data-composer-send]") === null, "no Send while Stop shows");
		await w.type("a steer");
		await present("[data-composer-send]");
		assert.ok(document.querySelector("[data-composer-stop]") === null, "Send while something is written");
	});

	// The desktop's run stays in the full app.
	it("a guest with Read alone reads and has no composer (phone)", async () => {
		const w = await opened("", { phone: true, as: "viewer" });
		await (await w.probe()).say({ text: "for Kim to read" }, context);
		await waitFor(() => assert.ok(document.body.textContent?.includes("for Kim to read"), "read"));
		await w.page.loaded();
		assert.ok(document.querySelector("[data-composer]") === null, "no composer");
	});

	// The desktop's run stays in the full app.
	it("a reader who may send writes and reads (phone)", async () => {
		// A Participant has Send and Stop together.
		const w = await opened("", { phone: true, as: "participant" });
		await (await w.probe()).say({ from: w.reader, text: "for Leo to read" }, context);
		await waitFor(() => assert.ok(document.body.textContent?.includes("for Leo to read"), "read"));
		await present("[data-composer] [data-message]");
	});

	// What the reader may do there (Configure, Archive) is the agent thing's: the field waits for it, the feed and the
	// conversation's choice held already.
	it("no composer while the session's agent thing loads; its field once it is held", async () => {
		const w = await waiting();
		w.show(<HeldMark session={w.session} />);
		await w.blocked();
		// The holds the composer waits on besides A, and the transcript's tokens (the composer's among them) drawn.
		await present("[data-held-mark]");
		await present("[data-transcript-scroller]");
		assert.ok(document.querySelector("[data-composer]") === null, "no composer while it loads");
		w.page.frames.release();
		await present("[data-composer] [data-message]");
	});

	it("@ suggests the workspace's people and inserts a mention, sent as @name", async () => {
		const w = await opened("");
		await w.type("ask ");
		await w.type("@An");
		await w.page.user.click(await present('[data-suggestions] [data-suggestion="Anna"]'));
		await present('[data-message] [data-chip-kind="mention"]');
		await w.send();
		await waitFor(() => assert.equal(w.calls("submit").length, 1, "one message sent"));
		const [{ parts }] = w.calls("submit") as { parts: (string | { label: string })[] }[];
		assert.equal(
			parts
				.map((part) => (typeof part === "string" ? part : `@${part.label}`))
				.join("")
				.trim(),
			"ask @Anna",
			"sent as @name",
		);
	});

	it("/compact compacts for a reader with Configure, offered in the / list; its instructions go, nothing is sent", async () => {
		const w = await opened("", { as: "editor" });
		const writer = await w.probe();
		await writer.seed({ count: 2, from: w.reader }, context);
		await w.type("/comp");
		await w.page.user.click(await present('[data-suggestions] [data-suggestion="compact"]'));
		await waitFor(() => assert.equal(field().trim(), "/compact", "the command inserted"));
		await w.type("keep the test names");
		await w.send();
		await waitFor(() => assert.deepEqual(w.calls("compact"), [{ instructions: "keep the test names" }]));
		await writer.letAnswer(context);
		await w.page.loaded();
		await present("[data-transcript-marker=compacted]:not([data-active])");
		await writer.seed({ count: 2, from: w.reader }, context);
		await w.type("/compact");
		await w.send();
		await waitFor(() => assert.deepEqual(w.calls("compact").at(-1), {}, "none typed: none"));
		await writer.letAnswer(context);
		await w.page.loaded();
		assert.deepEqual(w.calls("submit"), [], "nothing sent");
	});

	// ERNDL-1682: the compaction ran through the composer's action, which names no object: leaving the session let the
	// feed go after its linger, which cut the call, and `/compact` came back with an error though it compacted.
	it("keeps the feed held while /compact is out: leaving and the linger cut nothing, nothing comes back", async () => {
		const w = await opened("", { as: "editor" });
		const writer = await w.probe();
		await writer.seed({ count: 2, from: w.reader }, context);
		await w.type("/compact");
		await w.send();
		await waitFor(() => assert.equal(w.calls("compact").length, 1, "the compaction out"));
		await present("[data-transcript-marker=compacted][data-active]");
		const page = heldProbe(w.page.host);
		w.page.render(<p>away</p>);
		await gone("[data-composer]");
		await waitFor(() => assert.ok(page.lingering > 0, "the session's holds given back"));
		page.drain();
		// The page's eviction sends its releases by the next frame.
		await new Promise((frame) => requestAnimationFrame(frame));
		const feeds = new Set(
			w.page.frames
				.holds()
				.filter(({ contract }) => contract === AgentConversation.name)
				.map(({ id }) => id),
		);
		const released = w.page.frames.sent().filter((frame) => frame.kind === "release" && feeds.has(frame.id));
		assert.deepEqual(released, [], "the feed kept while its compaction is out");
		assert.equal(feeds.size, 1);
		await writer.letAnswer(context);
		await w.page.loaded();
		await waitFor(() => assert.ok(page.lingering > 0, "the compaction answered: the feed given back"));
		w.show();
		await present("[data-composer] [data-message]");
		await present("[data-transcript-marker=compacted]:not([data-active])");
		await w.page.loaded();
		assert.equal(field().trim(), "", "nothing put back");
		assert.ok(document.querySelector('[data-composer] [data-notice="negative"]') === null, "no refusal");
		assert.deepEqual(w.calls("submit"), [], "nothing sent");
	});

	it("/compact without Configure is a message as typed, and the / list doesn't offer it", async () => {
		const w = await opened("");
		// Two edits: key by key, Floating UI reports a ResizeObserver loop resizing the empty suggestions popup.
		await w.paste("/comp");
		// Its one source here (no prompt templates) answered, with nothing.
		await waitFor(() =>
			assert.ok(document.querySelector("[data-suggestions]")?.textContent?.includes("Nothing found"), "answered"),
		);
		assert.ok(document.querySelector('[data-suggestion="compact"]') === null, "not offered");
		await w.paste("act now");
		await gone("[data-suggestions]");
		await w.send();
		await waitFor(() => assert.equal(w.calls("submit").length, 1, "sent"));
		assert.deepEqual((w.calls("submit")[0] as { parts: unknown[] }).parts.join("").trim(), "/compact now");
		await w.page.loaded();
		assert.deepEqual(w.calls("compact"), []);
	});

	it("an answer's Quote quotes it into the composer: a short one in the text, a long one as a chip", async () => {
		const w = await opened("");
		const probe = await w.probe();
		await probe.stream({ text: "Short answer.", deltas: 1 }, context);
		// The composer comes once the reader and its feed's Send are known, which can be after the rows.
		await present("[data-composer] [data-message]");
		await w.page.user.click(await present("[data-transcript-quote]"));
		await waitFor(() => assert.ok(field().includes("> Short answer."), "the short answer in the text"));
		const long = Array.from({ length: 8 }, (_, i) => `Line ${i} of a long answer.`).join("\n\n");
		await probe.stream({ text: long, deltas: 1 }, context);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-transcript-quote]").length, 2));
		await w.page.user.click([...document.querySelectorAll<HTMLElement>("[data-transcript-quote]")].at(-1)!);
		await present('[data-message] [data-chip-kind="quote"]');
	});

	it("a placing view's fill replaces the whole draft with its text; an empty text empties it", async () => {
		// Its own composer on the page (no session view): the handle is the placing view's.
		const w = await composer();
		w.page.render(<Filler session={w.session} />);
		await w.type("half a thought");
		await w.page.user.click(await present("[data-fill='prompt']"));
		await waitFor(() => assert.equal(field(), "What tools do you have?"));
		await w.page.user.click(await present("[data-fill='empty']"));
		await waitFor(() => assert.equal(field(), ""));
	});

	it("a fill asked as the handle comes, before the field shows, is made once it shows", async () => {
		const w = await composer();
		w.page.render(<FillOnArrival session={w.session} />);
		await present("[data-message]");
		await waitFor(() => assert.equal(field(), "What tools do you have?"));
	});

	// The desktop's run stays in the full app.
	it("a refused send comes back with its reason above the field and its text in it (phone)", async () => {
		const w = await opened("", { phone: true });
		// A single long line stays text, not a chip. Over 1,000,000 characters, the feed's schema refuses it.
		const text = "x".repeat(1_000_001);
		await w.paste(text);
		await w.send();
		const notice = await present('[data-composer] [data-notice="negative"]');
		assert.equal(notice.textContent, "args/parts/0: expected at most 1000000 characters");
		await waitFor(() => assert.ok(field() === text, "the text came back"));
	});

	// Astra, review round 3: the Stop's record is written after the run ended, after the busy changes the composer
	// asked on; it must still arrive.
	it("puts the reader's own queued messages a Stop withdrew back into the draft, in queue order, each once", async () => {
		const w = await opened("");
		await present("[data-composer] [data-message]");
		const probe = await w.probe();
		const feed = await w.feed();
		await probe.busy({ on: true }, context);
		await present("[data-composer-stop]");
		await probe.queue({ from: w.reader, text: "use pnpm" }, context);
		await probe.queue({ from: { kind: "person", person: ids.person("leo"), name: "Leo" }, text: "Leo's" }, context);
		await probe.queue({ from: w.reader, text: "and run the tests" }, context);
		await probe.busy({ on: false }, context);
		await gone("[data-composer-stop]");
		// Only now does Stop withdraw the queue and put the messages into the sender's returns.
		await feed.abort(context);
		await waitFor(() => assert.match(field(), /use pnpm[\s\S]*and run the tests/, "both, in the order queued"));
		assert.ok(!field().includes("Leo's"), "never another's");
		assert.equal(w.calls("take").length, 1, "one take takes all of the reader's returned messages");
	});

	// Astra, review round 3 recheck: a take takes all the caller's rows in one commit, including one a later Stop
	// withdrew while that take waits.
	it("takes a message a later Stop withdrew with the ones before it, in queue order, also while the take waits", async () => {
		const w = await opened("");
		await present("[data-composer] [data-message]");
		const probe = await w.probe();
		const feed = await w.feed();
		const held = w.page.calls.hold(AgentConversation, "take");
		await probe.busy({ on: true }, context);
		await probe.queue({ from: w.reader, text: "first" }, context);
		await probe.queue({ from: w.reader, text: "second" }, context);
		await feed.abort(context);
		await held.made;
		assert.equal(w.calls("take").length, 1, "the first take out");
		await probe.busy({ on: true }, context);
		await probe.queue({ from: w.reader, text: "third" }, context);
		await feed.abort(context);
		await until(feed.returned, (items) => items.length === 3, context);
		await new Promise((frame) => requestAnimationFrame(frame));
		assert.equal(w.calls("take").length, 1, "nothing taken past the first while its take waits");
		held.release();
		await waitFor(() => assert.match(field(), /first[\s\S]*second[\s\S]*third/, "in the order queued"));
	});

	// The full app's run keeps an input method's Escape and the run the abort stops.
	for (const draft of ["a draft", " "]) {
		it(`Escape with a draft written stops nothing; with the field empty it stops the run (${JSON.stringify(draft)})`, async () => {
			const w = await opened("");
			await present("[data-composer] [data-message]");
			await (await w.probe()).busy({ on: true }, context);
			await present("[data-composer-stop]");
			await w.page.user.click(await present("[data-message]"));
			const abort = w.page.calls.hold(AgentConversation, "abort");
			await w.page.user.keyboard("{Escape}");
			await waitFor(() => assert.equal(w.calls("abort").length, 1, "the field empty: Escape stops"));
			await w.type(draft);
			// Stop's rule is the field Elanor calls empty: a space shows Send.
			await present("[data-composer-send]");
			await w.page.user.keyboard("{Escape}");
			await new Promise((frame) => requestAnimationFrame(frame));
			assert.equal(w.calls("abort").length, 1, `a written draft (${JSON.stringify(draft)}): Escape stops nothing`);
			abort.release();
			await w.page.loaded();
		});
	}

	// Mario (p4.mariozechner.at): a queued follow-up could not be taken back. The phone's run, and the queue running on
	// after it, stay in the full app.
	it("the reader's own queued messages: Cancel and Edit each put one back in the composer; Send now only for a steer; none for another's", async () => {
		const w = await opened("");
		await present("[data-composer] [data-message]");
		const probe = await w.probe();
		await probe.busy({ on: true }, context);
		for (const text of ["drop me", "edit me"]) await probe.queue({ from: w.reader, text }, context);
		await probe.queue({ from: w.reader, text: "send now me", whenBusy: "steer" }, context);
		await probe.queue({ from: { kind: "person", person: ids.person("leo"), name: "Leo" }, text: "Leo's" }, context);
		const queued = (text: string) =>
			[...document.querySelectorAll<HTMLElement>("[data-transcript-user][data-pending]")].find((row) =>
				row.querySelector("p")?.textContent?.startsWith(text),
			);
		await waitFor(() => assert.ok(queued("Leo's") !== undefined, "Leo's queued"));
		assert.ok(queued("Leo's")?.querySelector("[data-transcript-action]") === null, "no Edit or Cancel for another's");
		await waitFor(() => assert.ok(queued("drop me")?.querySelector('[data-transcript-action="cancel"]'), "Cancel"));
		assert.ok(
			queued("drop me")?.querySelector('[data-transcript-action="send-now"]') === null,
			"no Send now for a follow-up",
		);
		assert.ok(queued("send now me")?.querySelector('[data-transcript-action="send-now"]'), "Send now for a steer");
		await w.page.user.click(queued("drop me")!.querySelector<HTMLElement>('[data-transcript-action="cancel"]')!);
		await waitFor(() => assert.equal(w.calls("withdraw").length, 1, "Cancel takes it back"));
		await waitFor(() => assert.ok(field().includes("drop me"), "Cancel puts it back in the composer"));
		await w.page.user.click(queued("edit me")!.querySelector<HTMLElement>('[data-transcript-action="edit"]')!);
		await waitFor(() => assert.equal(w.calls("withdraw").length, 2, "Edit takes it back"));
		await waitFor(() => assert.ok(field().includes("edit me"), "Edit puts it back in the composer"));
	});

	it("coming, takes the focus on an untouched page", async () => {
		await opened("");
		const message = await present("[data-composer] [data-message]");
		await waitFor(() => assert.ok(message.contains(document.activeElement), "the field has the focus"));
	});

	it("coming, takes the focus, but not from text the reader selected meanwhile", async () => {
		const w = await composer();
		const words = document.body.appendChild(document.createElement("p"));
		words.style.userSelect = "text";
		words.textContent = "An answer's words";
		getSelection()!.selectAllChildren(words);
		w.show();
		const later = await present("[data-composer] [data-message]");
		// The field takes the focus in its first effects: a person's next move comes after them.
		await w.page.user.hover(later);
		await w.page.loaded();
		assert.equal(String(getSelection()), "An answer's words");
		assert.ok(!later.contains(document.activeElement), "the focus stays where it was");
	});

	// The person can open a row's menu before the conversation arrives (Session Settings in the coding app).
	// Let it arrive while the menu has the focus, or just after Escape gave the focus back to its trigger.
	for (const when of [
		"menu open",
		"after Escape",
		"on the opener",
		"on another control",
		"typing early",
		"pressing empty space",
	]) {
		it(`the arriving composer's focus with the reader ${when}`, async () => {
			const w = await waiting();
			w.show(
				<div style={{ position: "fixed", top: 0, left: 160, zIndex: 1 }}>
					<div data-empty="" style={{ width: 50, height: 25 }} />
					<button
						type="button"
						style={{ position: "fixed", left: 0, top: 0, zIndex: 1 }}
						data-open-session
						onClick={() => navigate(`/probe?session=${w.session}&visit=2`)}
					>
						Deploy fix
					</button>
					<button type="button" data-elsewhere>
						Elsewhere
					</button>
					<Menu.Root>
						<Menu.Trigger data-actions>Actions</Menu.Trigger>
						<Menu.Portal>
							<Menu.Positioner>
								<Menu.Popup data-actions-menu>
									<Menu.Item>Rename</Menu.Item>
								</Menu.Popup>
							</Menu.Positioner>
						</Menu.Portal>
					</Menu.Root>
				</div>,
			);
			await w.blocked();
			const { user } = w.page;
			const opener = await present("[data-open-session]");
			await user.click(opener);
			assert.ok(document.activeElement === opener, "on the control that navigated");
			if (when === "typing early") {
				opener.blur();
				await user.keyboard("hel");
			}
			if (when === "pressing empty space") await user.click(await present("[data-empty]"));
			if (when === "on another control") await user.click(await present("[data-elsewhere]"));
			if (when === "menu open" || when === "after Escape") {
				const trigger = await present("[data-actions]");
				await user.click(trigger);
				const menu = await present("[data-actions-menu][data-open]");
				await waitFor(() => assert.ok(menu.contains(document.activeElement), "in the menu"));
				if (when === "after Escape") {
					await user.keyboard("{Escape}");
					await waitFor(() => assert.ok(document.activeElement === trigger, "Escape returned the focus"));
				}
			}
			const before = document.activeElement;
			assert.ok(document.querySelector("[data-composer]") === null, "still loading");
			w.page.frames.release();
			const field = await present("[data-composer] [data-message]");
			// With the menu open its backdrop, not the field, receives the move.
			await user.mouse.move(field);
			await w.page.loaded();
			if (when === "on the opener" || when === "typing early" || when === "pressing empty space") {
				assert.ok(field.contains(document.activeElement), "the page handed off the focus");
				if (when === "typing early") {
					await user.keyboard("lo");
					assert.equal(field.textContent, "lo", "the rest was typed into the field");
				}
			} else assert.ok(document.activeElement === before, "the focus stayed where the reader moved it");
		});
	}

	it("a compaction's Cancel gives the focus back to the field, unless the reader moved it meanwhile", async () => {
		const w = await opened("");
		const message = await present("[data-composer] [data-message]");
		const probe = await w.probe();
		await probe.compaction({ step: "start" }, context);
		const cancel = await present("[data-transcript-cancel-compaction]");
		await w.page.user.click(cancel);
		await waitFor(() => assert.equal(w.calls("cancelCompaction").length, 1));
		await waitFor(() => assert.ok(message.contains(document.activeElement), "the field has the focus"));
		// The cancel held while the reader moves the focus to another control: it stays there.
		const cancelling = w.page.calls.hold(AgentConversation, "cancelCompaction");
		await w.page.user.click(cancel);
		await waitFor(() => assert.equal(w.calls("cancelCompaction").length, 2));
		const elsewhere = [...document.querySelectorAll<HTMLElement>("[data-composer] button:not([disabled])")].find(
			(button) => !message.contains(button),
		);
		assert.ok(elsewhere !== undefined, "another control");
		elsewhere.focus();
		// Compared with `ok`: a failed `equal` of two DOM nodes has node:assert inspect both, the whole document with them.
		assert.ok(document.activeElement === elsewhere, "the other control has the focus");
		cancelling.release();
		await w.page.loaded();
		// The held cancel settled on the page: a write made after its answer reaches the page on the same link after it,
		// so once the compaction's end shows, the answer was taken.
		await probe.compaction({ step: "end" }, context);
		await waitFor(() =>
			assert.ok(
				document.querySelector("[data-transcript-marker=compacted]")?.textContent?.includes("Context compacted"),
				"Context compacted",
			),
		);
		assert.ok(document.activeElement === elsewhere, "the focus stays where the reader moved it");
	});

	it("a refused Cancel of a compaction says why above the field, the focus staying on Cancel", async () => {
		const w = await opened("");
		await present("[data-composer] [data-message]");
		await (await w.probe()).compaction({ step: "start" }, context);
		const cancel = await present("[data-transcript-cancel-compaction]");
		w.page.calls.refuse(AgentConversation, "cancelCompaction", new Error("The compaction is gone."));
		await w.page.user.click(cancel);
		const notice = await present('[data-composer] [data-notice="negative"]');
		assert.ok(notice.textContent?.includes("The compaction is gone."), `the refusal said: ${notice.textContent}`);
		assert.ok(document.activeElement === cancel, "the focus stays on Cancel");
		assert.deepEqual(w.calls("cancelCompaction"), [{ task: 7 }]);
	});

	/**
	 * Sends `first` and TWO through the controlled composer, writes THREE, refuses `first`, puts the caret where `caret`
	 * says and writes `typed` there, refuses TWO: the field's text then.
	 */
	async function refusalsAroundEdit(first: string, caret: () => void, typed: string, edited: string): Promise<string> {
		const w = await opened("&controlled=1", { phone: true });
		for (const text of [first, "TWO"]) {
			await w.type(text);
			await w.send();
			await out(text);
		}
		await w.type("THREE");
		window.answerSend[first]!(true);
		await waitFor(() => assert.ok(field().includes(first), `${first} back`));
		caret();
		await w.page.user.keyboard(typed);
		await waitFor(() => assert.ok(field().includes(edited), `${edited} written`));
		window.answerSend.TWO!(true);
		await waitFor(() => assert.ok(field().includes("TWO"), "TWO back"));
		return field().trim();
	}

	/** Puts the caret at the end of the field. */
	function atEnd(): void {
		const message = document.querySelector<HTMLElement>("[data-message]")!;
		message.focus();
		const end = document.createRange();
		end.selectNodeContents(message);
		end.collapse(false);
		getSelection()?.removeAllRanges();
		getSelection()?.addRange(end);
	}

	// Astra, round 2 recheck 2 (item 4): an edit between two refusals put the second before the first. The desktop's runs
	// of these three stay in the full app.
	it("an edit between refusals keeps them in the order sent (phone)", async () => {
		assert.equal(
			await refusalsAroundEdit("ONE", atEnd, "!", "THREE!"),
			"ONE\nTWO\nTHREE!",
			"an edit kept the refusals in the order sent",
		);
	});

	// Astra, round 2 recheck 3: an emoji in the first refused send lost its place (code points against UTF-16 units).
	it("a refused send with an emoji keeps its place across an edit (phone)", async () => {
		assert.equal(
			await refusalsAroundEdit("ONE🚀", atEnd, "!", "THREE!"),
			"ONE🚀\nTWO\nTHREE!",
			"an emoji kept the refusals in the order sent",
		);
	});

	// Opus, round 2 recheck 3: an edit of a refused send's own text makes it the person's; the next refusal goes before.
	it("an edit of a refused send makes it the person's text: the next refusal goes before it, nothing twice (phone)", async () => {
		const afterOne = () => {
			const message = document.querySelector<HTMLElement>("[data-message]")!;
			message.focus();
			const walker = document.createTreeWalker(message, NodeFilter.SHOW_TEXT);
			let node = walker.nextNode() as Text | null;
			while (node !== null && !node.data.includes("ONE")) node = walker.nextNode() as Text | null;
			const at = document.createRange();
			at.setStart(node!, node!.data.indexOf("ONE") + 3);
			at.collapse(true);
			getSelection()?.removeAllRanges();
			getSelection()?.addRange(at);
		};
		assert.equal(
			await refusalsAroundEdit("ONE", afterOne, "x", "ONEx"),
			"TWO\nONEx\nTHREE",
			"an edited refused send became the person's text",
		);
	});
});

/**
 * Marks what the composer waits for besides the session's agent thing held on the page (the same references: one per
 * page): Deploy fix's main conversation's feed, its choice as the composer reads it, the reader. The commit drawing the
 * mark draws the composer as it stands with them.
 */
function HeldMark({ session }: { session: SessionId }) {
	const feed = useHeld(AgentConversation, { session, conversation: ROOT_CONVERSATION }, []);
	const choice = useHeld(ConversationChoice, { session, conversation: ROOT_CONVERSATION }, CHOICE_READ);
	const me = useMe();
	if (feed.kind !== "ready" || choice.kind !== "ready" || me?.kind !== "person") return null;
	const { model, name, archived } = choice.held.data;
	return <p data-held-mark="">{`${model?.model ?? "none"} ${name ?? "main"} ${archived}`}</p>;
}

/** Deploy fix's main conversation's composer as a placing view holds it, with a press that fills it and one that empties it. */
function Filler({ session }: { session: SessionId }) {
	const composer = useRef<SessionComposerHandle>(null);
	return (
		<>
			<SessionComposer conversation={ROOT_CONVERSATION} ref={composer} session={session} />
			<button data-fill="prompt" onClick={() => composer.current?.fill("What tools do you have?")} type="button">
				Fill
			</button>
			<button data-fill="empty" onClick={() => composer.current?.fill("")} type="button">
				Empty
			</button>
		</>
	);
}

/** Deploy fix's main conversation's composer, filled the moment its handle comes (before its field shows). */
function FillOnArrival({ session }: { session: SessionId }) {
	return (
		<SessionComposer
			conversation={ROOT_CONVERSATION}
			ref={(handle) => handle?.fill("What tools do you have?")}
			session={session}
		/>
	);
}

/** What the composer reads of its conversation's choice. */
const CHOICE_READ = ["model", "name", "archived"] as const;
