// The composer on page stand-ins (`composer.tsx`, `session-composer.tsx`, `send-menu.tsx`, `draft.ts`; the probe's
// page, `transcript-stand-ins.tsx`): Send steers and Send's menu sends either way, none with nothing written, nor where
// no session is (a touch screen's: no keys on its items); refused sends come back in the order sent, before what was
// written since, also when answered out of order, and across an edit between them (an emoji keeping its place, an edit
// of a refused send making it the person's text); a send the feed's schema refuses comes back with its reason; the
// draft kept across a page load; `@` suggests the session's people and a pick is sent as @name; an answer's Quote
// quotes a short answer into the text, a long one as a chip; a placing view's fill replaces the draft, also one asked
// before the field shows; Stop takes Send's place while the agent works and the field is empty, and Escape stops only
// then (a space written is not empty); the reader's own queued messages taken back (Cancel, Edit putting it back in the
// composer), none for another's; a guest with Read alone has no composer, a writer has, and not before the session's
// agent thing is held; `/compact [instructions]` compacts for a reader with Configure (the `/` list offering it),
// nothing sent, its feed kept held while it is out (leaving the session and the linger cut nothing, nothing comes
// back), and without Configure is a message as typed, the list silent; a compaction's Cancel gives the focus back to
// the field unless the reader moved it meanwhile, and a refused one says why above the field, the focus staying on
// Cancel. Enter, Alt+Enter, an input method, the caret after a real press, the focus, the model picker and a real run
// (an abort stopping it, the queue running on) stay in the browser: `composer.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { AgentConversation, ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import { ids, PHONE, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { insertText, type StandInAnswers } from "@earendil-works/pi-roam/v1/testing/page";
import { Menu, navigate, useHeld, useMe } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useRef } from "react";
import type { ConversationStandIn, ConversationTick } from "../../../test/conversation-stand-in.ts";
import { heldProbe } from "../../../test/held-probe.ts";
import { SessionComposer, type SessionComposerHandle } from "../contract.web.ts";
import { ANNA, party, READER, type TranscriptWorld, transcriptWorld } from "./transcript-stand-ins.tsx";

const deploy = ids.workspace("deploy-fix");

let w: TranscriptWorld | undefined;

afterEach(async () => {
	// A compaction a failed case left open goes first: the page's close waits on its call.
	compaction?.resolve();
	cancelling?.resolve();
	await w?.close(context);
	w = undefined;
});

/**
 * The answers of the page's calls: a message sent (`submit`), taken back (`withdraw`) or a run stopped (`abort`) taken;
 * every mention readable (`Mentions.check`).
 */
const ANSWERS: StandInAnswers = ({ method, args }) => {
	switch (method) {
		case "check":
			return (args as { mentions: unknown[] }).mentions.map(() => "readable");
		case "take":
			// Let through at once, unless a case holds this item's take.
			return held.get((args as { item: number }).item)?.promise.then(() => null) ?? null;
		case "compact":
			// Answered at once, unless a case holds compactions open.
			return compaction?.promise.then(() => null) ?? null;
		case "cancelCompaction":
			// Answered at once, unless a case holds the cancel or refuses it.
			if (cancelRefused !== undefined) throw new Error(cancelRefused);
			return cancelling?.promise.then(() => null) ?? null;
		default:
			return null;
	}
};

/** The takes a case holds back, by item, until it resolves them. */
const held = new Map<number, PromiseWithResolvers<void>>();

/** The gate a case holds compactions open with, until it resolves it. */
let compaction: PromiseWithResolvers<void> | undefined;

/** The gate a case holds a compaction's cancel with, until it resolves it. */
let cancelling: PromiseWithResolvers<void> | undefined;

/** The words a case refuses a compaction's cancel with. */
let cancelRefused: string | undefined;

afterEach(() => {
	held.clear();
	compaction = undefined;
	cancelling = undefined;
	cancelRefused = undefined;
});

/**
 * The probe's page on Deploy fix at `query`, drawn: the reader's ticks on its conversations (`ticks`), Anna in its
 * people (the suggestions' list), its calls answered (`ANSWERS`); a page loaded again over `again`'s conversations and
 * storage.
 */
async function opened(
	query: string,
	options: {
		readonly phone?: true;
		readonly ticks?: readonly ConversationTick[];
		readonly again?: { readonly conversations: ConversationStandIn; readonly storage: Record<string, string> };
		/** What the reader does on the page before its conversation shows. */
		readonly before?: () => void;
	} = {},
): Promise<TranscriptWorld> {
	w = await transcriptWorld(
		{
			sessions: [
				{
					session: deploy,
					name: "Deploy fix",
					people: [party(ANNA, "Anna")],
					...(options.ticks === undefined ? {} : { ticks: options.ticks }),
					...(options.again === undefined ? {} : { conversations: options.again.conversations }),
				},
			],
			query: `?session=${deploy}${query}`,
			answers: ANSWERS,
			...(options.phone === undefined ? {} : { viewport: PHONE }),
			...(options.again === undefined ? {} : { storage: options.again.storage }),
		},
		context,
	);
	options.before?.();
	w.show();
	return w;
}

/** The calls of `method` the page made so far, their arguments. */
function calls(method: string): unknown[] {
	return w!.page.log.calls.filter((call) => call.method === method).map((call) => call.args);
}

/** The probe's writes into Deploy fix. */
function probe() {
	return w!.conversations.get(deploy)!.probe;
}

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** The composer's text, its paragraphs a line each (jsdom has no `innerText`). */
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

/** Writes `text` at the end of the composer's field (a click puts the caret there first). */
async function type(text: string): Promise<void> {
	const message = await present("[data-message]");
	if (!message.contains(document.activeElement)) await w!.page.user.click(message);
	insertText(message, text);
	await waitFor(() => assert.ok(field().includes(text), `the field holds ${text}`));
}

/** Presses Send, once it takes a press. */
async function send(): Promise<void> {
	const button = await present("[data-composer-send]");
	await waitFor(() => assert.equal((button as HTMLButtonElement).disabled, false, "Send takes a press"));
	await w!.page.user.click(button);
}

/**
 * A right click on Send: its menu's way in. Aimed at the menu's trigger around it, where a browser's lands too: a
 * disabled Send (nothing written) takes no pointer event of user-event's, so the click would prove nothing.
 */
async function rightClickSend(): Promise<void> {
	const button = await present("[data-composer-send]");
	await w!.page.user.pointer({ keys: "[MouseRight]", target: button.parentElement! });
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

describe("the composer on page stand-ins", () => {
	// The desktop's run, with Enter and Alt+Enter, stays in the browser.
	it("Send steers; Send's menu sends either way, none with nothing written, no keys on a touch screen (phone)", async () => {
		await opened("&controlled=1", { phone: true });
		await type("pressed");
		await send();
		assert.equal(await sentAs("pressed"), "steer", "Send steers");
		await waitFor(() => assert.equal(field().trim(), "", "the field emptied"));
		await rightClickSend();
		await new Promise((frame) => requestAnimationFrame(frame));
		assert.ok(document.querySelector("[data-composer-send-menu]") === null, "no menu with nothing written");
		for (const [text, item] of [
			["queued", "followUp"],
			["steered", "steer"],
		] as const) {
			await type(text);
			await rightClickSend();
			const pick = await present(`[data-composer-send-menu] [data-composer-send-as="${item}"]`);
			assert.equal(
				document.querySelectorAll("[data-composer-send-menu] kbd kbd").length,
				0,
				"no keys on a touch screen's items",
			);
			await w!.page.user.click(pick);
			assert.equal(await sentAs(text), item, `the menu's ${item}`);
			await waitFor(() =>
				assert.ok(document.querySelector("[data-composer-send-menu]") === null, "the menu closed"),
			);
			await waitFor(() => assert.equal(field().trim(), "", "the field emptied"));
		}
		assert.deepEqual(w!.page.errors, []);
	});

	it("no Send menu where no session is: nothing works there to steer", async () => {
		await opened("&controlled=1&noSession=1");
		await type("first message");
		await rightClickSend();
		// A menu opens in the event's own handling: a frame later it would be there.
		await new Promise((frame) => requestAnimationFrame(frame));
		assert.ok(document.querySelector("[data-composer-send-menu]") === null, "no menu where no session is");
		assert.deepEqual(w!.page.errors, []);
	});

	// Astra, round 2 (must 3): two refused sends came back in the reverse order.
	it("refused sends come back in the order they were sent, before what was written since", async () => {
		await opened("&controlled=1");
		for (const text of ["first send", "second send"]) {
			await type(text);
			await send();
			await out(text);
		}
		await type("third unsent");
		window.answerSend["first send"]!(true);
		window.answerSend["second send"]!(true);
		await waitFor(() =>
			assert.match(field(), /first send\s+second send\s+third unsent/, "the refusals back in the order sent"),
		);
		assert.deepEqual(w!.page.errors, []);
	});

	// Astra, round 2 recheck (item 3): refusals answered out of order came back in the order they were answered.
	it("refused sends come back in the order sent, also when answered out of order", async () => {
		await opened("&controlled=1");
		for (const text of ["ONE", "TWO"]) {
			await type(text);
			await send();
			await out(text);
		}
		await type("THREE");
		window.answerSend.TWO!(true);
		await waitFor(() => assert.ok(field().includes("TWO"), "TWO back"));
		window.answerSend.ONE!(true);
		await waitFor(() => assert.ok(field().includes("ONE"), "ONE back"));
		assert.equal(field().trim(), "ONE\nTWO\nTHREE", "the refusals back in the order sent");
		assert.deepEqual(w!.page.errors, []);
	});

	it("Stop while the agent works and the field is empty", async () => {
		await opened("");
		await present("[data-composer] [data-message]");
		await w!.conversations.get(deploy)!.probe.busy({ on: true }, context);
		// Working, the field empty: Stop in Send's place.
		await present("[data-composer-stop]");
		assert.ok(document.querySelector("[data-composer-send]") === null, "no Send while Stop shows");
		await type("a steer");
		await present("[data-composer-send]");
		assert.ok(document.querySelector("[data-composer-stop]") === null, "Send while something is written");
		assert.deepEqual(w!.page.errors, []);
	});

	// The desktop's run stays in the browser.
	it("a guest with Read alone reads and has no composer (phone)", async () => {
		await opened("", { phone: true, ticks: ["read"] });
		await w!.conversations.get(deploy)!.probe.say({ text: "for Kim to read" }, context);
		await waitFor(() => assert.ok(document.body.textContent?.includes("for Kim to read"), "read"));
		assert.ok(document.querySelector("[data-composer]") === null, "no composer");
		assert.deepEqual(w!.page.errors, []);
	});

	// The desktop's run stays in the browser.
	it("a reader who may send writes and reads (phone)", async () => {
		await opened("", { phone: true, ticks: ["read", "send"] });
		await w!.conversations.get(deploy)!.probe.say({ from: READER, text: "for Leo to read" }, context);
		await waitFor(() => assert.ok(document.body.textContent?.includes("for Leo to read"), "read"));
		await present("[data-composer] [data-message]");
		assert.deepEqual(w!.page.errors, []);
	});

	// What the reader may do there (Configure, Archive) is the agent thing's: the field waits for it, the feed and the
	// conversation's choice held already.
	it("no composer while the session's agent thing loads; its field once it is held", async () => {
		const opens = Promise.withResolvers<void>();
		w = await transcriptWorld(
			{
				sessions: [{ session: deploy, name: "Deploy fix" }],
				query: `?session=${deploy}`,
				agentOpens: opens.promise,
			},
			context,
		);
		w.show(<HeldMark />);
		// The holds the composer waits on besides A, and the transcript's tokens (the composer's among them) drawn.
		await present("[data-held-mark]");
		await present("[data-transcript-scroller]");
		assert.ok(document.querySelector("[data-composer]") === null, "no composer while it loads");
		opens.resolve();
		await present("[data-composer] [data-message]");
		assert.deepEqual(w.page.errors, []);
	});

	it("@ suggests the workspace's people and inserts a mention, sent as @name", async () => {
		await opened("");
		await type("ask ");
		await type("@An");
		await w!.page.user.click(await present('[data-suggestions] [data-suggestion="Anna"]'));
		await present('[data-message] [data-chip-kind="mention"]');
		await send();
		await waitFor(() => assert.equal(calls("submit").length, 1, "one message sent"));
		const [{ parts }] = calls("submit") as { parts: (string | { label: string })[] }[];
		assert.equal(
			parts
				.map((part) => (typeof part === "string" ? part : `@${part.label}`))
				.join("")
				.trim(),
			"ask @Anna",
			"sent as @name",
		);
		assert.deepEqual(w!.page.errors, []);
	});

	it("/compact compacts for a reader with Configure, offered in the / list; its instructions go, nothing is sent", async () => {
		await opened("", { ticks: ["read", "send", "stop", "configure"] });
		await type("/comp");
		await w!.page.user.click(await present('[data-suggestions] [data-suggestion="compact"]'));
		await waitFor(() => assert.equal(field().trim(), "/compact", "the command inserted"));
		await type("keep the test names");
		await send();
		await waitFor(() => assert.deepEqual(calls("compact"), [{ instructions: "keep the test names" }]));
		await type("/compact");
		await send();
		await waitFor(() => assert.deepEqual(calls("compact").at(-1), {}, "none typed: none"));
		assert.deepEqual(calls("submit"), [], "nothing sent");
		assert.deepEqual(w!.page.errors, []);
	});

	// ERNDL-1682: the compaction ran through the composer's action, which names no object: leaving the session let the
	// feed go after its linger, which cut the call, and `/compact` came back with an error though it compacted.
	it("keeps the feed held while /compact is out: leaving and the linger cut nothing, nothing comes back", async () => {
		compaction = Promise.withResolvers<void>();
		await opened("", { ticks: ["read", "send", "stop", "configure"] });
		await type("/compact");
		await send();
		await waitFor(() => assert.equal(calls("compact").length, 1, "the compaction out"));
		const page = heldProbe(w!.page.host);
		w!.page.render(<p>away</p>);
		await waitFor(() => assert.ok(page.lingering > 0, "the session's holds given back"));
		page.drain();
		// The page's eviction sends its releases by the next frame.
		await new Promise((frame) => requestAnimationFrame(frame));
		const feeds = new Set(
			w!.page.frames
				.holds()
				.filter(({ contract }) => contract === AgentConversation.name)
				.map(({ id }) => id),
		);
		const released = w!.page.frames.sent().filter((frame) => frame.kind === "release" && feeds.has(frame.id));
		assert.deepEqual(released, [], "the feed kept while its compaction is out");
		compaction.resolve();
		await waitFor(() => assert.ok(page.lingering > 0, "the compaction answered: the feed given back"));
		w!.show();
		await present("[data-composer] [data-message]");
		assert.equal(field().trim(), "", "nothing put back");
		assert.ok(document.querySelector('[data-composer] [data-notice="negative"]') === null, "no refusal");
		assert.deepEqual(calls("submit"), [], "nothing sent");
		assert.deepEqual(w!.page.errors, []);
	});

	it("/compact without Configure is a message as typed, and the / list doesn't offer it", async () => {
		await opened("");
		await type("/comp");
		// Its one source here (no prompt templates) answered, with nothing.
		await waitFor(() =>
			assert.ok(document.querySelector("[data-suggestions]")?.textContent?.includes("Nothing found"), "answered"),
		);
		assert.ok(document.querySelector('[data-suggestion="compact"]') === null, "not offered");
		await type("act now");
		await send();
		await waitFor(() => assert.equal(calls("submit").length, 1, "sent"));
		assert.deepEqual((calls("submit")[0] as { parts: unknown[] }).parts.join("").trim(), "/compact now");
		assert.deepEqual(calls("compact"), []);
		assert.deepEqual(w!.page.errors, []);
	});

	it("an answer's Quote quotes it into the composer: a short one in the text, a long one as a chip", async () => {
		await opened("");
		await probe().stream({ text: "Short answer.", deltas: 1 }, context);
		// The composer comes once the reader and its feed's Send are known, which can be after the rows.
		await present("[data-composer] [data-message]");
		await w!.page.user.click(await present("[data-transcript-quote]"));
		await waitFor(() => assert.ok(field().includes("> Short answer."), "the short answer in the text"));
		const long = Array.from({ length: 8 }, (_, i) => `Line ${i} of a long answer.`).join("\n\n");
		await probe().stream({ text: long, deltas: 1 }, context);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-transcript-quote]").length, 2));
		await w!.page.user.click([...document.querySelectorAll<HTMLElement>("[data-transcript-quote]")].at(-1)!);
		await present('[data-message] [data-chip-kind="quote"]');
		assert.deepEqual(w!.page.errors, []);
	});

	it("a placing view's fill replaces the whole draft with its text; an empty text empties it", async () => {
		// Its own composer on the page (no session view): the handle is the placing view's.
		w = await transcriptWorld(
			{
				sessions: [{ session: deploy, name: "Deploy fix", people: [party(ANNA, "Anna")] }],
				query: "",
				answers: ANSWERS,
			},
			context,
		);
		w.show(<Filler />);
		await type("half a thought");
		await w.page.user.click(await present("[data-fill='prompt']"));
		await waitFor(() => assert.equal(field(), "What tools do you have?"));
		await w.page.user.click(await present("[data-fill='empty']"));
		await waitFor(() => assert.equal(field(), ""));
		assert.deepEqual(w.page.errors, []);
	});

	it("a fill asked as the handle comes, before the field shows, is made once it shows", async () => {
		w = await transcriptWorld(
			{
				sessions: [{ session: deploy, name: "Deploy fix", people: [party(ANNA, "Anna")] }],
				query: "",
				answers: ANSWERS,
			},
			context,
		);
		w.show(<FillOnArrival />);
		await present("[data-message]");
		await waitFor(() => assert.equal(field(), "What tools do you have?"));
		assert.deepEqual(w.page.errors, []);
	});

	// The desktop's run stays in the browser.
	it("a refused send comes back with its reason above the field and its text in it (phone)", async () => {
		await opened("", { phone: true });
		// Longer than a message may be (1,000,000 characters): the feed's schema refuses it.
		await type("x".repeat(1_000_001));
		await send();
		await present('[data-composer] [data-notice="negative"]');
		await waitFor(() => assert.ok(field().length >= 1_000_001, "the text came back"));
		assert.deepEqual(w!.page.errors, []);
	});

	// The desktop's run stays in the browser.
	it("keeps the draft across a page load (phone)", async () => {
		await opened("", { phone: true });
		await type("half a thought");
		const conversations = w!.conversations.get(deploy)!;
		const storage = Object.fromEntries(Object.entries(localStorage));
		// The page loaded again: a new page on the same conversations, with what the last left in storage.
		await w!.page.close(context);
		w = undefined;
		let again: TranscriptWorld | undefined;
		try {
			again = await opened("", { phone: true, again: { conversations, storage } });
			await waitFor(() => assert.ok(field().includes("half a thought"), "the draft back"));
			assert.deepEqual(again.page.errors, []);
		} finally {
			// The page loaded again first, then the conversations it was given (not its own to close).
			w = undefined;
			await again?.close(context);
			await conversations.close(context);
		}
	});

	// Astra, review round 3: the Stop's record is written after the run ended, after the busy changes the composer
	// asked on; it must still arrive.
	it("puts the reader's own queued messages a Stop withdrew back into the draft, in queue order, each once", async () => {
		await opened("");
		await present("[data-composer] [data-message]");
		await probe().busy({ on: true }, context);
		await present("[data-composer-stop]");
		await probe().busy({ on: false }, context);
		await waitFor(() => assert.ok(document.querySelector("[data-composer-stop]") === null, "the run ended"));
		// The Stop's record lands last, with another person's message the reader never gets.
		await w!.conversations.get(deploy)!.returns(
			[
				{ item: 7, person: ANNA, said: "use pnpm", mentions: [] },
				{ item: 8, person: ids.person("leo"), said: "Leo's", mentions: [] },
				{ item: 9, person: ANNA, said: "and run the tests", mentions: [] },
			],
			context,
		);
		await waitFor(() => assert.match(field(), /use pnpm[\s\S]*and run the tests/, "both, in the order queued"));
		assert.ok(!field().includes("Leo's"), "never another's");
		assert.deepEqual(
			calls("take").map((args) => (args as { item: number }).item),
			[7, 9],
			"one take each",
		);
		assert.deepEqual(w!.page.errors, []);
	});

	// Astra, review round 3 recheck: takes were ordered within one change of the returns, not across them.
	it("takes a message a later Stop withdrew after the ones before it, also while their take waits", async () => {
		await opened("");
		await present("[data-composer] [data-message]");
		const conversations = w!.conversations.get(deploy)!;
		held.set(7, Promise.withResolvers<void>());
		await conversations.returns(
			[
				{ item: 7, person: ANNA, said: "first", mentions: [] },
				{ item: 9, person: ANNA, said: "second", mentions: [] },
			],
			context,
		);
		await waitFor(() => assert.equal(calls("take").length, 1, "7's take out"));
		await conversations.returns([{ item: 11, person: ANNA, said: "third", mentions: [] }], context);
		await new Promise((frame) => requestAnimationFrame(frame));
		assert.equal(calls("take").length, 1, "nothing taken past 7 while its take waits");
		held.get(7)!.resolve();
		await waitFor(() => assert.match(field(), /first[\s\S]*second[\s\S]*third/, "in the order queued"));
		assert.deepEqual(
			calls("take").map((args) => (args as { item: number }).item),
			[7, 9, 11],
		);
		assert.deepEqual(w!.page.errors, []);
	});

	// The browser's run keeps an input method's Escape and the run the abort stops.
	for (const draft of ["a draft", " "]) {
		it(`Escape with a draft written stops nothing; with the field empty it stops the run (${JSON.stringify(draft)})`, async () => {
			await opened("");
			await present("[data-composer] [data-message]");
			await probe().busy({ on: true }, context);
			await present("[data-composer-stop]");
			await w!.page.user.click(await present("[data-message]"));
			await w!.page.user.keyboard("{Escape}");
			await waitFor(() => assert.equal(calls("abort").length, 1, "the field empty: Escape stops"));
			await type(draft);
			// Stop's rule is the field Elanor calls empty: a space shows Send.
			await present("[data-composer-send]");
			await w!.page.user.keyboard("{Escape}");
			await new Promise((frame) => requestAnimationFrame(frame));
			assert.equal(calls("abort").length, 1, `a written draft (${JSON.stringify(draft)}): Escape stops nothing`);
			assert.deepEqual(w!.page.errors, []);
		});
	}

	// Mario (p4.mariozechner.at): a queued follow-up could not be taken back. The phone's run, and the queue running on
	// after it, stay in the browser.
	it("the reader's own queued messages: Cancel and Edit each put one back in the composer; none for another's", async () => {
		await opened("");
		await present("[data-composer] [data-message]");
		await probe().busy({ on: true }, context);
		for (const text of ["drop me", "edit me"]) await probe().queue({ from: READER, text }, context);
		await probe().queue({ from: { kind: "person", person: ids.person("leo"), name: "Leo" }, text: "Leo's" }, context);
		const queued = (text: string) =>
			[...document.querySelectorAll<HTMLElement>("[data-transcript-user][data-pending]")].find((row) =>
				row.querySelector("p")?.textContent?.startsWith(text),
			);
		await waitFor(() => assert.ok(queued("Leo's") !== undefined, "Leo's queued"));
		assert.ok(queued("Leo's")?.querySelector("[data-transcript-action]") === null, "no Edit or Cancel for another's");
		await waitFor(() => assert.ok(queued("drop me")?.querySelector('[data-transcript-action="cancel"]'), "Cancel"));
		await w!.page.user.click(queued("drop me")!.querySelector<HTMLElement>('[data-transcript-action="cancel"]')!);
		await waitFor(() => assert.equal(calls("withdraw").length, 1, "Cancel takes it back"));
		await waitFor(() => assert.ok(field().includes("drop me"), "Cancel puts it back in the composer"));
		await w!.page.user.click(queued("edit me")!.querySelector<HTMLElement>('[data-transcript-action="edit"]')!);
		await waitFor(() => assert.equal(calls("withdraw").length, 2, "Edit takes it back"));
		await waitFor(() => assert.ok(field().includes("edit me"), "Edit puts it back in the composer"));
		assert.deepEqual(w!.page.errors, []);
	});

	it("coming, takes the focus, but not from text the reader selected meanwhile", async () => {
		await opened("");
		const message = await present("[data-composer] [data-message]");
		await waitFor(() => assert.ok(message.contains(document.activeElement), "the field has the focus"));
		await w!.close(context);
		// The composer comes once the agent thing and the feed are held, a moment after the page: selecting an answer's
		// words right away lost the selection to the field.
		await opened("", {
			before: () => {
				const words = document.body.appendChild(document.createElement("p"));
				words.textContent = "An answer's words";
				getSelection()!.selectAllChildren(words);
			},
		});
		const later = await present("[data-composer] [data-message]");
		// The field takes the focus in its first effects: a person's next move comes after them.
		await w!.page.user.hover(later);
		assert.equal(String(getSelection()), "An answer's words");
		assert.ok(!later.contains(document.activeElement), "the focus stays where it was");
		assert.deepEqual(w!.page.errors, []);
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
			const opens = Promise.withResolvers<void>();
			w = await transcriptWorld(
				{
					sessions: [{ session: deploy, name: "Deploy fix" }],
					query: `?session=${deploy}`,
					agentOpens: opens.promise,
				},
				context,
			);
			w.show(
				<>
					<button type="button" data-open-session onClick={() => navigate(`/probe?session=${deploy}&visit=2`)}>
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
				</>,
			);
			try {
				const { user } = w.page;
				const opener = await present("[data-open-session]");
				await user.click(opener);
				assert.ok(document.activeElement === opener, "on the control that navigated");
				if (when === "typing early") {
					opener.blur();
					await user.keyboard("hel");
				}
				if (when === "pressing empty space") await user.click(document.body);
				if (when === "on another control") await user.click(await present("[data-elsewhere]"));
				if (when === "menu open" || when === "after Escape") {
					const trigger = await present("[data-actions]");
					await user.click(trigger);
					const menu = await present("[data-actions-menu]");
					await waitFor(() => assert.ok(menu.contains(document.activeElement), "in the menu"));
					if (when === "after Escape") {
						await user.keyboard("{Escape}");
						await waitFor(() => assert.ok(document.activeElement === trigger, "Escape returned the focus"));
					}
				}
				const before = document.activeElement;
				assert.ok(document.querySelector("[data-composer]") === null, "still loading");
				opens.resolve();
				const field = await present("[data-composer] [data-message]");
				await user.hover(field);
				if (when === "on the opener" || when === "typing early" || when === "pressing empty space") {
					assert.ok(field.contains(document.activeElement), "the page handed off the focus");
					if (when === "typing early") {
						await user.keyboard("lo");
						assert.equal(field.textContent, "lo", "the rest was typed into the field");
					}
				} else assert.ok(document.activeElement === before, "the focus stayed where the reader moved it");
				assert.deepEqual(w.page.errors, []);
			} finally {
				opens.resolve();
			}
		});
	}

	it("a compaction's Cancel gives the focus back to the field, unless the reader moved it meanwhile", async () => {
		await opened("");
		const message = await present("[data-composer] [data-message]");
		await probe().compaction({ step: "start" }, context);
		const cancel = await present("[data-transcript-cancel-compaction]");
		await w!.page.user.click(cancel);
		await waitFor(() => assert.equal(calls("cancelCompaction").length, 1));
		await waitFor(() => assert.ok(message.contains(document.activeElement), "the field has the focus"));
		// The cancel held while the reader moves the focus to another control: it stays there.
		cancelling = Promise.withResolvers<void>();
		await w!.page.user.click(cancel);
		await waitFor(() => assert.equal(calls("cancelCompaction").length, 2));
		const elsewhere = [...document.querySelectorAll<HTMLElement>("[data-composer] button:not([disabled])")].find(
			(button) => !message.contains(button),
		);
		assert.ok(elsewhere !== undefined, "another control");
		elsewhere.focus();
		// Compared with `ok`: a failed `equal` of two DOM nodes has node:assert inspect both, the whole document with them.
		assert.ok(document.activeElement === elsewhere, "the other control has the focus");
		cancelling.resolve();
		// The held cancel settled on the page: a write made after its answer reaches the page on the same link after it,
		// so once the compaction's end shows, the answer was taken.
		await probe().compaction({ step: "end" }, context);
		await waitFor(() =>
			assert.ok(
				document.querySelector("[data-transcript-marker=compacted]")?.textContent?.includes("Context compacted"),
				"Context compacted",
			),
		);
		assert.ok(document.activeElement === elsewhere, "the focus stays where the reader moved it");
		assert.deepEqual(w!.page.errors, []);
	});

	it("a refused Cancel of a compaction says why above the field, the focus staying on Cancel", async () => {
		await opened("");
		await present("[data-composer] [data-message]");
		await probe().compaction({ step: "start" }, context);
		const cancel = await present("[data-transcript-cancel-compaction]");
		cancelRefused = "The compaction is gone.";
		await w!.page.user.click(cancel);
		const notice = await present('[data-composer] [data-notice="negative"]');
		assert.ok(notice.textContent?.includes("The compaction is gone."), `the refusal said: ${notice.textContent}`);
		assert.ok(document.activeElement === cancel, "the focus stays on Cancel");
		assert.deepEqual(calls("cancelCompaction"), [{ task: 7 }]);
		assert.deepEqual(w!.page.errors, []);
	});

	/**
	 * Sends `first` and TWO through the controlled composer, writes THREE, refuses `first`, puts the caret where `caret`
	 * says and writes `typed` there, refuses TWO: the field's text then.
	 */
	async function refusalsAroundEdit(first: string, caret: () => void, typed: string, edited: string): Promise<string> {
		await opened("&controlled=1", { phone: true });
		for (const text of [first, "TWO"]) {
			await type(text);
			await send();
			await out(text);
		}
		await type("THREE");
		window.answerSend[first]!(true);
		await waitFor(() => assert.ok(field().includes(first), `${first} back`));
		caret();
		insertText(document.querySelector<HTMLElement>("[data-message]")!, typed);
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
	// of these three stay in the browser.
	it("an edit between refusals keeps them in the order sent (phone)", async () => {
		assert.equal(
			await refusalsAroundEdit("ONE", atEnd, "!", "THREE!"),
			"ONE\nTWO\nTHREE!",
			"an edit kept the refusals in the order sent",
		);
		assert.deepEqual(w!.page.errors, []);
	});

	// Astra, round 2 recheck 3: an emoji in the first refused send lost its place (code points against UTF-16 units).
	it("a refused send with an emoji keeps its place across an edit (phone)", async () => {
		assert.equal(
			await refusalsAroundEdit("ONE🚀", atEnd, "!", "THREE!"),
			"ONE🚀\nTWO\nTHREE!",
			"an emoji kept the refusals in the order sent",
		);
		assert.deepEqual(w!.page.errors, []);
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
		assert.deepEqual(w!.page.errors, []);
	});
});

/**
 * Marks what the composer waits for besides the session's agent thing held on the page (the same references: one per
 * page): Deploy fix's main conversation's feed, its choice as the composer reads it, the reader. The commit drawing the
 * mark draws the composer as it stands with them.
 */
function HeldMark() {
	const session = sessionOf(deploy);
	const feed = useHeld(AgentConversation, { session, conversation: ROOT_CONVERSATION }, []);
	const choice = useHeld(ConversationChoice, { session, conversation: ROOT_CONVERSATION }, CHOICE_READ);
	const me = useMe();
	if (feed.kind !== "ready" || choice.kind !== "ready" || me?.kind !== "person") return null;
	const { model, name, archived } = choice.held.data;
	return <p data-held-mark="">{`${model?.model ?? "none"} ${name ?? "main"} ${archived}`}</p>;
}

/** Deploy fix's main conversation's composer as a placing view holds it, with a press that fills it and one that empties it. */
function Filler() {
	const composer = useRef<SessionComposerHandle>(null);
	return (
		<>
			<SessionComposer conversation={ROOT_CONVERSATION} ref={composer} session={sessionOf(deploy)} />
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
function FillOnArrival() {
	return (
		<SessionComposer
			conversation={ROOT_CONVERSATION}
			ref={(handle) => handle?.fill("What tools do you have?")}
			session={sessionOf(deploy)}
		/>
	);
}

/** What the composer reads of its conversation's choice. */
const CHOICE_READ = ["model", "name", "archived"] as const;
