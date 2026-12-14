// The composer on a page (ERNDL-1267 test 14; `composer.tsx` and `session-composer.tsx`, the composer ported from p3's
// transcript plugin): Enter sends and Shift+Enter adds a line, an input method's Enter never sends (on a phone Enter
// adds a line and only Send sends); Send and Enter steer, Alt+Enter queues, and Send's menu sends either way (none with
// nothing written, nor where no session is); a refused send comes back with its reason above the field and its text in it; the
// draft is kept across a page load; a long paste goes in as a chip and is sent as its text; `@` suggests the
// workspace's people and inserts a mention; an answer's Quote quotes it into the composer; Stop takes Send's place only
// for a holder with Stop, only while the field is empty, and Escape stops a run; the model picker in the footer sets
// the main conversation's model for a holder of Configure, a refused pick says why beside it, and a narrow composer
// leaves the model's provider out and cuts the model's name before the level, and no model to answer (none offered, or
// the choice no longer offered) is said above the field; the reader's own queued messages taken back (Cancel drops one,
// Edit puts one back in the composer, the rest of the queue runs); no composer for a reader without Send (Kim, a guest:
// Read only); Leo, given Send alone, writes and reads.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import {
	BACKGROUND_CONTEXT as context,
	type P4Principal,
	type Reference,
	type SessionId,
	type Source,
	sessionOf,
	until,
	withTicks,
} from "@earendil-works/p4/v1";
import type { ModelChoice } from "@earendil-works/p4/v1/harness";
import { ModelProviderV1 } from "@earendil-works/p4/v1/providers";
import { AgentConversation, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type PageWorld,
	PHONE,
	pageWorld,
	ROOT_CONVERSATION,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import type { ConversationView } from "@earendil-works/p4/v1/worker";
import { gatedFrames, gateFrames, releaseFrames } from "../../../test/page-tools.ts";
import { ProbeProvider, TranscriptProbe } from "../../../test/plugins/transcript-probe/contract.ts";
import { agentThingOf, asAgents } from "../../../test/sessions-server.ts";
import { frames } from "../../../test/transcript-page.ts";

const PROBE = fileURLToPath(new URL("../../../test/plugins/transcript-probe/", import.meta.url));

/** A person, as the test model provider is made by one. */
type Person = Extract<P4Principal, { kind: "person" }>;

/** Who makes the sessions: the test. */
const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

const LOOKS: readonly { readonly name: string; readonly viewport: Viewport; readonly scheme: "light" | "dark" }[] = [
	{ name: "phone", viewport: PHONE, scheme: "light" },
	{ name: "desktop", viewport: DESKTOP, scheme: "dark" },
];

/** A world as `role`, a session in Team and its agent thing; the probe's page open on it. */
async function composerWorld(look: (typeof LOOKS)[number], role: "participant" | "guest", name: string) {
	const world = await pageWorld({
		plugins: [PROBE, TEST_MODEL_PROVIDER],
		viewport: look.viewport,
		colorScheme: look.scheme,
		as: role,
		name,
	});
	await world.recordFrames();
	const session = sessionOf(
		await world.store((store, ctx) =>
			store.makeWorkspace(
				{ kind: SessionWorkspace.name, workspace: world.team, name: "Deploy fix", input: {}, by: BY },
				ctx,
			),
		),
	);
	const agent = await agentThingOf(world.page.server.host, session, context);
	// An Editor row on the agent thing: Configure (a Participant sends and stops).
	const configure = () => world.role(world.party, "editor", { workspace: session, thing: agent });
	const writer = <T>(fn: (probe: Reference<typeof TranscriptProbe>) => Promise<T>) =>
		world.page.server.host.root(async (ctx) => fn(await ctx.get(TranscriptProbe, { session })), context);
	const at = `/probe?session=${session}`;
	return {
		world,
		session,
		agent,
		configure,
		writer,
		// The draft is kept on the device (localStorage, beside the page's sign-in): each case starts from an empty one.
		show: async (query = "") => {
			await world.page.open(`${at}${query}`);
			await world.page.browser.evaluate(
				`for (const key of Object.keys(localStorage)) if (key.startsWith("pi.transcript.composer:")) localStorage.removeItem(key)`,
			);
			await world.page.open(`${at}${query}`);
		},
		reload: () => world.page.open(at),
	};
}

/** Closes `world` once its page and server reported no error. */
async function closing(world: PageWorld | undefined): Promise<void> {
	if (world === undefined) return;
	try {
		assert.deepEqual(world.page.browser.errors, []);
		assert.deepEqual(world.page.server.errors, []);
	} finally {
		await world.close();
	}
}

/** Presses Enter with Shift. */
async function shiftEnter(world: PageWorld): Promise<void> {
	// A key event with its text, as a keyboard sends it: without `text` nothing is typed (Opus, round 2).
	for (const [type, text] of [
		["keyDown", "\r"],
		["keyUp", undefined],
	] as const) {
		await world.page.browser.call("Input.dispatchKeyEvent", {
			type,
			key: "Enter",
			code: "Enter",
			windowsVirtualKeyCode: 13,
			modifiers: 8,
			...(text === undefined ? {} : { text }),
		});
	}
}

/** Presses Alt+Enter. */
async function altEnter(world: PageWorld): Promise<void> {
	for (const [type, text] of [
		["keyDown", "\r"],
		["keyUp", undefined],
	] as const) {
		await world.page.browser.call("Input.dispatchKeyEvent", {
			type,
			key: "Enter",
			code: "Enter",
			windowsVirtualKeyCode: 13,
			modifiers: 1,
			...(text === undefined ? {} : { text }),
		});
	}
}

/** A right click in the middle of what `selector` matches, as a mouse makes it (a press and a release). */
async function rightClick(world: PageWorld, selector: string): Promise<void> {
	const b = world.page.browser;
	await world.shows(selector);
	const { x, y } = await b.evaluate<{ x: number; y: number }>(
		`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`,
	);
	for (const type of ["mousePressed", "mouseReleased"] as const) {
		await b.call("Input.dispatchMouseEvent", { type, x, y, button: "right", buttons: 2, clickCount: 1 });
	}
}

/** Whether session `session`'s main conversation has a run going on (`pi.live.run`), read as the server. */
function runGoesOn(world: PageWorld, session: SessionId): Promise<boolean> {
	return world.page.server.host.root(async (ctx) => {
		const feed = withTicks(await ctx.get(AgentConversation, { session, conversation: ROOT_CONVERSATION }), "read")!;
		const view = (await until(feed.view, (value) => value !== null, ctx)) as ConversationView;
		return (view.docs["pi.live"] as { run?: unknown } | undefined)?.run !== undefined;
	}, context);
}

/** The main conversation's own model on session `session`'s agent thing, as the agent thing has it. */
async function mainModel(world: PageWorld, session: SessionId): Promise<unknown> {
	return asAgents(
		world.page.server.host,
		session,
		async (agent, ctx) =>
			(await until(agent.settings, () => true, ctx)).rows.find((row) => row.conversation === ROOT_CONVERSATION)
				?.model,
		context,
	);
}

/** Waits until session `session`'s main conversation's own model is `expected` (looked at once a frame, 600 times). */
async function modelBecomes(world: PageWorld, session: SessionId, expected: unknown): Promise<void> {
	for (let tries = 0; tries < 600; tries++) {
		if (isDeepStrictEqual(await mainModel(world, session), expected)) return;
		await frames(world.page.browser, 1);
	}
	assert.deepEqual(await mainModel(world, session), expected, "the main conversation's model");
}

/** Presses Backspace in the focused element. */
async function backspace(world: PageWorld): Promise<void> {
	for (const type of ["rawKeyDown", "keyUp"] as const) {
		await world.page.browser.call("Input.dispatchKeyEvent", {
			type,
			key: "Backspace",
			code: "Backspace",
			windowsVirtualKeyCode: 8,
		});
	}
}

/**
 * A new session in Team named `name` whose main conversation runs on the probe's model (a new provider thing of its
 * own, in the session: offered to its agents only, so the cases after it still find Team without models): its answers
 * wait until the run is stopped or the probe releases them.
 */
async function runningSession(world: PageWorld, name: string): Promise<SessionId> {
	const running = sessionOf(
		await world.store((store, ctx) =>
			store.makeWorkspace(
				{
					kind: SessionWorkspace.name,
					workspace: world.team,
					name,
					input: { model: null, location: null },
					by: BY,
				},
				ctx,
			),
		),
	);
	const provider = await world.store((store, ctx) =>
		store.make({ kind: ProbeProvider.name, name: "Probe models", workspace: running, input: {}, by: BY }, ctx),
	);
	// The probe's model, chosen by the session's agents as they choose any.
	const model = { provider: ids.thing(provider, ModelProviderV1), model: ids.model("m1"), thinking: "off" } as const;
	await asAgents(world.page.server.host, running, (agent, ctx) => agent.setModel!({ model }, ctx), context);
	return running;
}

/** A page expression: the queued message row (faded) whose text starts with `text`, else `undefined`. */
const queuedRow = (text: string) =>
	`[...document.querySelectorAll("[data-transcript-user][data-pending]")].find((row) => row.querySelector("p")?.textContent.startsWith(${JSON.stringify(text)}))`;

/** A page expression: whether the message saying `text` is in the transcript, placed (with its time). */
const answered = (text: string) =>
	`[...document.querySelectorAll("[data-transcript-user]:not([data-pending])")].some((row) => row.querySelector("p")?.textContent === ${JSON.stringify(text)} && row.querySelector("time") !== null)`;

/**
 * Takes back the reader's own queued message starting with `text` by `action` (`edit`, `cancel`): its icon beside it on
 * a desktop, on a phone a tap on its bubble and the item of the menu that opens.
 */
async function takeBack(world: PageWorld, phone: boolean, text: string, action: "edit" | "cancel"): Promise<void> {
	const b = world.page.browser;
	const mark = `data-take-back-${action}`;
	await b.evaluate(`${queuedRow(text)}.setAttribute(${JSON.stringify(mark)}, "")`);
	if (phone) {
		await b.click(`[${mark}] [data-transcript-bubble-menu]`);
		await world.shows(`[data-transcript-actions] [data-transcript-action="${action}"]`);
		await b.click(`[data-transcript-actions] [data-transcript-action="${action}"]`);
	} else {
		await b.click(`[${mark}] [data-transcript-action="${action}"]`);
	}
}

/**
 * A page expression: how far the transcript's last drawn row ends above the end of the list's view (its scroller's
 * bottom edge), in px.
 */
const LAST_ROW_GAP = `(() => { const scroller = document.querySelector("[data-transcript-scroller]");
	const rows = scroller.querySelectorAll("[data-row-key]");
	return scroller.getBoundingClientRect().bottom - rows[rows.length - 1].getBoundingClientRect().bottom; })()`;

/** The composer's text. */
const field = (world: PageWorld) => world.page.browser.text("[data-message]");

describe("the composer", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS) {
		describe(`${look.name}, ${look.scheme}`, () => {
			let w: Awaited<ReturnType<typeof composerWorld>>;
			before(async () => {
				w = await composerWorld(look, "participant", "Anna");
			});
			after(() => closing(w?.world));

			it("Enter sends and empties the field; Shift+Enter adds a line; an input method's Enter never sends", async () => {
				await w.show();
				await w.world.shows("[data-composer] [data-message]");
				await w.world.page.browser.type("[data-message]", "hello agent");
				await w.world.page.browser.enter();
				if (look.viewport.phone) {
					// A touch screen: Enter adds a line; only Send sends.
					await frames(w.world.page.browser, 4);
					assert.ok(
						(
							await w.world.page.browser.evaluate<string>(`document.querySelector("[data-message]").innerText`)
						).includes("\n"),
						"Enter added a line on a phone",
					);
					assert.equal(await w.world.gone("[data-transcript-user]"), true, "Enter sent nothing on a phone");
					await w.world.page.browser.click("[data-composer-send]");
				}
				await w.world.page.browser.wait(
					`document.querySelector("[data-transcript-user]")?.textContent.includes("hello agent")`,
				);
				assert.equal((await field(w.world)).trim(), "");
				// A sent message lives only in the page: a page load never brings it back as a draft.
				await w.reload();
				await w.world.shows("[data-composer] [data-message]");
				assert.equal((await field(w.world)).trim(), "", "a sent message came back after a page load");
				await w.world.page.browser.type("[data-message]", "first line");
				await shiftEnter(w.world);
				await w.world.page.browser.call("Input.insertText", { text: "second line" });
				assert.match(
					await w.world.page.browser.evaluate<string>(`document.querySelector("[data-message]").innerText`),
					/first line\nsecond line/,
				);
				await w.world.page.browser.call("Input.imeSetComposition", {
					text: "かな",
					selectionStart: 2,
					selectionEnd: 2,
				});
				await w.world.page.browser.enter();
				await w.world.page.browser.call("Input.insertText", { text: "" });
				assert.match(await field(w.world), /second line/, "still in the field");
				assert.equal(await w.world.gone(`[data-transcript-user]:nth-of-type(2)`), true);
			});

			it("a refused send comes back with its reason above the field and its text in it", async () => {
				await w.show();
				await w.world.shows("[data-composer] [data-message]");
				await w.world.page.browser.click("[data-message]");
				// Longer than a message may be (1,000,000 characters): the feed's schema refuses it.
				await w.world.page.browser.call("Input.insertText", { text: "x".repeat(1_000_001) });
				await w.world.page.browser.click("[data-composer-send]");
				await w.world.shows('[data-composer] [data-notice="negative"]');
				assert.ok((await field(w.world)).length >= 1_000_001, "the text came back");
			});

			it("keeps the draft across a page load", async () => {
				await w.show();
				await w.world.shows("[data-composer] [data-message]");
				await w.world.page.browser.type("[data-message]", "half a thought");
				await w.reload();
				await w.world.page.browser.wait(
					`document.querySelector("[data-message]")?.textContent.includes("half a thought")`,
				);
			});

			it("a long paste goes in as a chip and is sent as its text", async () => {
				await w.show();
				await w.world.shows("[data-composer] [data-message]");
				await w.world.page.browser.click("[data-message]");
				const pasted = Array.from({ length: 12 }, (_, i) => `pasted line ${i}`).join("\n");
				await w.world.page.browser.evaluate(`(() => {
					const data = new DataTransfer();
					data.setData("text/plain", ${JSON.stringify(pasted)});
					document.querySelector("[data-message]").dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
				})()`);
				await w.world.shows('[data-message] [data-chip-kind="paste"]');
				await w.world.page.browser.click("[data-composer-send]");
				await w.world.page.browser.wait(`document.body.textContent.includes("pasted line 11")`);
			});

			it("@ suggests the workspace's people and inserts a mention, sent as @name", async () => {
				await w.show();
				await w.world.shows("[data-composer] [data-message]");
				await w.world.page.browser.type("[data-message]", "ask @An");
				await w.world.shows('[data-suggestions] [data-suggestion="Anna"]');
				// The list lays out over a frame or two (its popup positioned): pick once it rests.
				await frames(w.world.page.browser, 3);
				await w.world.page.browser.click('[data-suggestion="Anna"]');
				await w.world.shows('[data-message] [data-chip-kind="mention"]');
				await w.world.page.browser.click("[data-composer-send]");
				await w.world.page.browser.wait(`document.body.textContent.includes("ask @Anna")`);
			});

			it("an answer's Quote quotes it into the composer: a short one in the text, a long one as a chip", async () => {
				await w.writer((probe) => probe.stream({ text: "Short answer.", deltas: 1 }, context));
				await w.show();
				await w.world.shows("[data-transcript-quote]");
				// The composer comes once the reader (`Me`) and its feed's Send are known, which on a fresh page can be
				// after the rows: a Quote pressed before it has no handle to quote into (b-coding saw it under load).
				await w.world.shows("[data-composer] [data-message]");
				await w.world.page.browser.click("[data-transcript-quote]");
				await w.world.page.browser.wait(
					`document.querySelector("[data-message]")?.textContent.includes("> Short answer.")`,
				);
				const long = Array.from({ length: 8 }, (_, i) => `Line ${i} of a long answer.`).join("\n\n");
				await w.writer((probe) => probe.stream({ text: long, deltas: 1 }, context));
				await w.world.page.browser.wait(`document.querySelectorAll("[data-transcript-quote]").length === 2`);
				await w.world.page.browser.evaluate(
					`[...document.querySelectorAll("[data-transcript-quote]")].at(-1).click()`,
				);
				await w.world.shows('[data-message] [data-chip-kind="quote"]');
			});

			it("Stop while the agent works and the field is empty; Escape stops", async () => {
				await w.show();
				await w.world.shows("[data-composer] [data-message]");
				await w.writer((probe) => probe.busy({ on: true }, context));
				// Working, the field empty: Stop in Send's place.
				await w.world.shows("[data-composer-stop]");
				assert.equal(await w.world.gone("[data-composer-send]"), true);
				await w.world.page.browser.type("[data-message]", "a steer");
				await w.world.shows("[data-composer-send]");
				assert.equal(await w.world.gone("[data-composer-stop]"), true, "Send while something is written");
				await w.writer((probe) => probe.busy({ on: false }, context));
			});

			it("Escape stops a run (the probe's model answers only once its run is aborted)", async () => {
				const running = await runningSession(w.world, "Running");
				await w.world.page.open(`/probe?session=${running}`);
				await w.world.page.browser.type("[data-message]", "run until stopped");
				await w.world.page.browser.click("[data-composer-send]");
				await w.world.shows("[data-composer-stop]");
				// Ramiz's 0aadb2233 (p3): messages sent while the agent works are queued, faded, with no time; the last of
				// a run queued the same way carries the run's note.
				for (const text of ["queued one", "queued two"]) {
					await w.world.page.browser.type("[data-message]", text);
					await w.world.page.browser.click("[data-composer-send]");
					await w.world.page.browser.wait(`document.body.textContent.includes(${JSON.stringify(text)})`);
				}
				const queued = await w.world.page.browser.evaluate<{ text: string; time: boolean }[]>(
					`[...document.querySelectorAll("[data-transcript-user]")].filter((row) => row.textContent.includes("queued")).map((row) => ({
						text: row.textContent, time: row.querySelector("time") !== null }))`,
				);
				assert.equal(queued.length, 2);
				assert.ok(
					queued.every((row) => !row.time),
					"no time on a queued message",
				);
				assert.doesNotMatch(queued[0]!.text, /Queued \(/, "the run's note only on its last");
				assert.match(queued[1]!.text, /Queued \((steer|follow-up)\)/);
				// Astra, round 2 (must 4): Escape cancelling an input method's composition stopped the run.
				await w.world.page.browser.click("[data-message]");
				await w.world.page.browser.call("Input.imeSetComposition", {
					text: "かな",
					selectionStart: 2,
					selectionEnd: 2,
				});
				await w.world.page.browser.escape();
				await frames(w.world.page.browser, 8);
				assert.equal(await runGoesOn(w.world, running), true, "an input method's Escape stops nothing");
				await w.world.page.browser.call("Input.insertText", { text: "" });
				for (let i = 0; i < 2; i++) await backspace(w.world);
				// Astra, round 1 (must 4, and its recheck): Escape with a draft written stopped the run, also a draft of
				// one space (the button shows Send then); Stop's rule is the field Elanor calls empty.
				for (const draft of ["a draft", " "]) {
					await w.world.page.browser.type("[data-message]", draft);
					await w.world.shows("[data-composer-send]");
					await w.world.page.browser.escape();
					await frames(w.world.page.browser, 4);
					assert.equal(
						await runGoesOn(w.world, running),
						true,
						`a written draft (${JSON.stringify(draft)}): Escape stops nothing`,
					);
					for (let i = 0; i < draft.length; i++) await backspace(w.world);
				}
				await w.world.shows("[data-composer-stop]");
				await w.world.page.browser.escape();
				await w.world.page.browser.wait(`document.querySelector("[data-composer-stop]") === null`);
				await w.world.shows("[data-composer-send]");
				assert.equal(await runGoesOn(w.world, running), false);
			});

			// Mario (p4.mariozechner.at): a queued follow-up could not be taken back.
			it("the reader's own queued messages: Cancel drops one, Edit puts one back in the composer; the rest runs", async () => {
				const running = await runningSession(w.world, "Queue");
				const b = w.world.page.browser;
				const probe = <T>(fn: (probe: Reference<typeof TranscriptProbe>) => Promise<T>) =>
					w.world.page.server.host.root(
						async (ctx) => fn(await ctx.get(TranscriptProbe, { session: running })),
						context,
					);
				await w.world.page.open(`/probe?session=${running}`);
				await b.type("[data-message]", "run until released");
				await b.click("[data-composer-send]");
				await w.world.shows("[data-composer-stop]");
				for (const text of ["keep me", "drop me", "edit me "]) {
					await b.type("[data-message]", text);
					if (text === "edit me ") {
						// With a mention, which Edit puts back as its chip.
						await b.type("[data-message]", "@An");
						await w.world.shows('[data-suggestions] [data-suggestion="Anna"]');
						await frames(b, 3);
						await b.click('[data-suggestion="Anna"]');
						await w.world.shows('[data-message] [data-chip-kind="mention"]');
					}
					// Queued until the run ended, through Send's menu (Send itself steers).
					await rightClick(w.world, "[data-composer-send]");
					await b.click('[data-composer-send-menu] [data-composer-send-as="followUp"]');
					await b.wait(`${queuedRow(text.trim())} !== undefined`);
				}
				// Someone else's queued message: no Edit, no Cancel for the reader.
				await probe((writer) =>
					writer.queue(
						{ text: "Leo's", from: { kind: "person", person: ids.person("leo"), name: "Leo" } },
						context,
					),
				);
				await b.wait(`${queuedRow("Leo's")} !== undefined`);
				assert.equal(
					await b.evaluate<boolean>(`${queuedRow("Leo's")}.querySelector("[data-transcript-action]") === null`),
					true,
				);
				assert.equal(
					await b.evaluate<boolean>(
						`${queuedRow("Leo's")}.querySelector("[data-transcript-bubble-menu]") === null`,
					),
					true,
					"another person's queued message has no menu",
				);
				await takeBack(w.world, look.viewport.phone === true, "drop me", "cancel");
				await b.wait(`document.body.textContent.includes("drop me") === false`);
				assert.equal((await field(w.world)).trim(), "", "Cancel puts nothing in the composer");
				await takeBack(w.world, look.viewport.phone === true, "edit me", "edit");
				await b.wait(`${queuedRow("edit me")} === undefined`);
				await b.wait(`document.querySelector("[data-message]").innerText.includes("edit me")`);
				await w.world.shows('[data-message] [data-chip-kind="mention"]');
				assert.equal(
					await b.evaluate<boolean>(`document.querySelector("[data-message]").contains(document.activeElement)`),
					true,
					"Edit gives the field the focus",
				);
				// The run answers; the queue left runs: "keep me" and Leo's, each answered, nothing else.
				for (let i = 0; i < 3; i++) await probe((writer) => writer.letAnswer(context));
				await b.wait(`(${answered("keep me")}) && (${answered("Leo's")})`);
				await b.wait(`document.querySelectorAll('[data-transcript-answer="final"]').length === 3`);
				assert.equal(await runGoesOn(w.world, running), false);
				// The queue's rows follow the live tail a frame after the committed entries.
				await b.wait(`document.querySelector("[data-transcript-user][data-pending]") === null`);
				const said = await b.evaluate<string[]>(
					`[...document.querySelectorAll("[data-transcript-user]")].map((row) => row.querySelector("p")?.textContent ?? "")`,
				);
				assert.deepEqual(said, ["run until released", "keep me", "Leo's"], "the taken back ones never ran");
			});

			// Mario (p4.mariozechner.at): taking back queued messages while the agent worked left their room as an empty
			// gap above the composer until the run ended.
			it("taking back queued messages while the agent works leaves no gap below the transcript's last row", async () => {
				const running = await runningSession(w.world, "Gap");
				const b = w.world.page.browser;
				// A transcript taller than the view, so its end sits right above the composer.
				await w.world.page.server.host.root(
					async (ctx) => (await ctx.get(TranscriptProbe, { session: running })).seed({ count: 30 }, ctx),
					context,
				);
				await w.world.page.open(`/probe?session=${running}`);
				await w.world.shows("[data-composer] [data-message]");
				await b.type("[data-message]", "run until stopped");
				await b.click("[data-composer-send]");
				await w.world.shows("[data-composer-stop]");
				await frames(b, 6);
				const before = await b.evaluate<number>(LAST_ROW_GAP);
				for (const text of ["first follow-up", "second follow-up"]) {
					await b.type("[data-message]", text);
					await b.click("[data-composer-send]");
					await b.wait(`${queuedRow(text)} !== undefined`);
				}
				await frames(b, 6);
				await takeBack(w.world, look.viewport.phone === true, "first follow-up", "cancel");
				await b.wait(`${queuedRow("first follow-up")} === undefined`);
				await takeBack(w.world, look.viewport.phone === true, "second follow-up", "edit");
				await b.wait(`document.querySelector("[data-transcript-user][data-pending]") === null`);
				await b.wait(`document.querySelector("[data-message]").innerText.includes("second follow-up")`);
				await frames(b, 6);
				const after = await b.evaluate<number>(LAST_ROW_GAP);
				const spacer = await b.evaluate<number>(
					`document.querySelector('[data-transcript-spacer="bottom"]').offsetHeight`,
				);
				assert.ok(spacer <= 1, `no room held below the rows: the bottom spacer is ${spacer} px`);
				assert.ok(
					Math.abs(after - before) <= 1,
					`the last row ends where it did before the queue: ${after} px above the list's end, was ${before} px`,
				);
				// Stop the run (the field holds the edited message: the run's Stop is the feed's).
				await w.world.page.server.host.root(async (ctx) => {
					const feed = withTicks(
						await ctx.get(AgentConversation, { session: running, conversation: ROOT_CONVERSATION }),
						"stop",
					)!;
					await feed.abort(ctx);
				}, context);
			});

			it("the picker sets the main conversation's model for a holder of Configure; a refused pick says why", async () => {
				const provider = await testModelProvider(
					w.world.page.server,
					{ workspace: w.world.team, by: w.world.page.as as Person },
					context,
				);
				await w.show();
				// Without Configure the picker shows the choice as plain text.
				await w.world.shows('[data-composer-footer] [data-providers-picker="read"]');
				await w.configure();
				await w.world.page.browser.wait(
					`document.querySelector("[data-composer-footer] [data-providers-model-trigger]") !== null`,
				);
				await w.world.page.browser.click("[data-composer-footer] [data-providers-model-trigger]");
				await w.world.page.browser.click('[data-providers-models] [data-providers-model="faux-1"]');
				await w.world.page.browser.wait(
					`document.querySelector("[data-composer-footer] [data-providers-model-trigger]")?.textContent.includes("faux-1")`,
				);
				await modelBecomes(w.world, w.session, { provider, model: ids.model("faux-1"), thinking: "medium" });
				// Held on the wire until the provider is gone: the server refuses a model no longer offered; the pick
				// showed at once, and the previous choice comes back with a notice above the field.
				await gateFrames(w.world.page, '"faux-thinking"');
				await w.world.page.browser.click("[data-composer-footer] [data-providers-model-trigger]");
				await w.world.page.browser.click('[data-providers-models] [data-providers-model="faux-thinking"]');
				await w.world.page.browser.wait(
					`document.querySelector("[data-composer-footer] [data-providers-model-trigger]")?.textContent.includes("faux-thinking")`,
				);
				await gatedFrames(w.world.page);
				await w.world.store((store, ctx) => store.remove({ workspace: w.world.team, thing: provider }, ctx));
				await releaseFrames(w.world.page);
				await w.world.shows('[data-composer] [data-notice="negative"]');
				assert.match(await w.world.page.browser.text('[data-composer] [data-notice="negative"]'), /faux-thinking/);
				// The previous choice shows again (as text: with the provider gone there is nothing left to pick).
				await w.world.page.browser.wait(
					`document.querySelector("[data-composer-footer]")?.textContent.includes("faux-1") && !document.querySelector("[data-composer-footer]").textContent.includes("faux-thinking")`,
				);
				assert.deepEqual(await mainModel(w.world, w.session), {
					provider,
					model: ids.model("faux-1"),
					thinking: "medium",
				});
			});

			it("no model to answer is said above the field: none offered here, or the choice no longer offered", async () => {
				const b = w.world.page.browser;
				const state = "[data-composer] [data-composer-state]";
				/** Sets the main conversation's own choice, as the session's agents choose it. */
				const choose = (model: ModelChoice | null) =>
					asAgents(
						w.world.page.server.host,
						w.session,
						(agent, ctx) => agent.setModel!({ conversation: ROOT_CONVERSATION, model }, ctx),
						context,
					);
				await w.configure();
				await choose(null);
				await w.show();
				// No provider offers a model and nothing is chosen: a warning without a × above the field, and the
				// footer's picker asks to choose one (its list the way to add a model provider).
				await w.world.shows(state);
				assert.match(await b.text(state), /^No models here: .*Messages get no answer until one does\.$/);
				assert.equal(await b.evaluate(`document.querySelector("${state} button") === null`), true, "no ×");
				assert.equal(
					await b.evaluate(
						`document.querySelector("[data-composer-footer] [data-providers-model-trigger]")?.textContent`,
					),
					"Choose a model",
					"the footer's picker asks",
				);
				const provider = await testModelProvider(
					w.world.page.server,
					{ workspace: w.world.team, by: w.world.page.as },
					context,
				);
				try {
					// A model offered and chosen: nothing to say.
					await choose({ provider, model: ids.model("faux-1"), thinking: "medium" });
					await w.world.shows("[data-composer-footer] [data-providers-model-trigger]");
					await b.wait(`document.querySelector(${JSON.stringify(state)}) === null`);
				} finally {
					await w.world.store((store, ctx) => store.remove({ workspace: w.world.team, thing: provider }, ctx));
				}
				// Its provider gone: the choice shows as it is, unmarked, and the notice says why no answer comes.
				await w.world.shows(state);
				assert.match(await b.text(state), /^faux-1 isn't offered here any more: messages get no answer/);
				const footer = await b.text("[data-composer-footer]");
				assert.ok(footer.includes("faux-1") && !footer.includes("Not available"), footer);
			});

			// ERNDL-1545 round 1, Astra must 2: picking the chosen model again wrote it again, and a refusal named a
			// thinking level.
			it("the model shown, picked again, sends nothing", async () => {
				const provider = await testModelProvider(
					w.world.page.server,
					{ workspace: w.world.team, by: w.world.page.as as Person },
					context,
				);
				await w.configure();
				await w.show();
				const b = w.world.page.browser;
				const trigger = "[data-composer-footer] [data-providers-model-trigger]";
				try {
					await b.click(trigger);
					await b.click('[data-providers-models] [data-providers-model="faux-thinking"]');
					await modelBecomes(w.world, w.session, {
						provider,
						model: ids.model("faux-thinking"),
						thinking: "medium",
					});
					await b.wait(`document.querySelector("[data-composer-footer] [data-providers-thinking]") !== null`);
					// From here every frame naming the model is held: the first held is the first write after this.
					await gateFrames(w.world.page, '"faux-thinking"');
					await b.click(trigger);
					await b.click('[data-providers-models] [data-providers-model="faux-thinking"]');
					await b.wait(`document.querySelector("[data-providers-models]") === null`);
					await b.click("[data-composer-footer] [data-providers-thinking]");
					await b.click('[data-providers-levels] [data-providers-level="high"]');
					await gatedFrames(w.world.page);
					assert.equal(
						await b.evaluate(
							`new TextDecoder().decode(new Uint8Array(window.gate.held[0][2])).includes('"high"')`,
						),
						true,
						"the reselected model sent no write before the level's",
					);
					await releaseFrames(w.world.page);
					await modelBecomes(w.world, w.session, {
						provider,
						model: ids.model("faux-thinking"),
						thinking: "high",
					});
					assert.equal(await w.world.gone('[data-composer] [data-notice="negative"]'), true);
				} finally {
					await w.world.store((store, ctx) => store.remove({ workspace: w.world.team, thing: provider }, ctx));
				}
			});

			it("the footer's model shows its provider in brackets; a narrow composer leaves it out and cuts the name before the level", async () => {
				const provider = await testModelProvider(
					w.world.page.server,
					{ workspace: w.world.team, by: w.world.page.as },
					context,
				);
				await w.configure();
				await w.show();
				const b = w.world.page.browser;
				const trigger = "[data-composer-footer] [data-providers-model-trigger]";
				const level = "[data-composer-footer] [data-providers-thinking]";
				const name = `${trigger} [data-providers-name]`;
				const levelText = `${level} > :first-child`;
				try {
					await b.click(trigger);
					await b.click('[data-providers-models] [data-providers-model="faux-thinking"]');
					await b.wait(`document.querySelector(${JSON.stringify(level)}) !== null`);
					// The text as drawn: a provider left out by the stylesheet is not in it.
					const label = await b.evaluate<string>(`document.querySelector(${JSON.stringify(trigger)}).innerText`);
					assert.equal(label.includes("("), !look.viewport.phone, `the footer's model reads "${label}"`);
					// Narrower than a phone's page goes (the composer's own width set, step by step): where the model's name
					// is first cut, the level is still whole.
					const steps = await b.evaluate<{ name: number | undefined; whole: boolean }>(
						`(() => {
							const composer = document.querySelector("[data-composer]");
							const cut = (selector) => { const e = document.querySelector(selector); return e.scrollWidth > e.clientWidth; };
							const steps = { name: undefined, whole: false };
							for (let width = 400; width >= 80 && steps.name === undefined; width -= 2) {
								composer.style.inlineSize = width + "px";
								if (cut(${JSON.stringify(name)})) {
									steps.name = width;
									steps.whole = !cut(${JSON.stringify(levelText)});
								}
							}
							composer.style.removeProperty("inline-size");
							return steps;
						})()`,
					);
					assert.ok(
						steps.name !== undefined && steps.whole,
						`the name is cut before the level: ${JSON.stringify(steps)}`,
					);
				} finally {
					await w.world.store((store, ctx) => store.remove({ workspace: w.world.team, thing: provider }, ctx));
				}
			});

			it("Send and Enter steer, Alt+Enter queues; Send's menu sends either way, none with nothing written", async () => {
				await w.show("&controlled=1");
				const b = w.world.page.browser;
				const phone = look.viewport.phone === true;
				const sentAs = async (text: string) => {
					await b.wait(`window.sentAs?.[${JSON.stringify(text)}] !== undefined`);
					return b.evaluate<string>(`window.sentAs[${JSON.stringify(text)}]`);
				};
				await w.world.shows("[data-composer] [data-message]");
				await b.type("[data-message]", "pressed");
				await b.click("[data-composer-send]");
				assert.equal(await sentAs("pressed"), "steer", "Send steers");
				if (!phone) {
					await b.type("[data-message]", "entered");
					await b.enter();
					assert.equal(await sentAs("entered"), "steer", "Enter steers");
					await b.type("[data-message]", "alt entered");
					await altEnter(w.world);
					assert.equal(await sentAs("alt entered"), "followUp", "Alt+Enter queues");
				}
				await rightClick(w.world, "[data-composer-send]");
				await frames(b, 4);
				assert.equal(await w.world.gone("[data-composer-send-menu]"), true, "no menu with nothing written");
				for (const [text, item] of [
					["queued", "followUp"],
					["steered", "steer"],
				] as const) {
					await b.type("[data-message]", text);
					await rightClick(w.world, "[data-composer-send]");
					await w.world.shows(`[data-composer-send-menu] [data-composer-send-as="${item}"]`);
					assert.equal(
						await b.evaluate<number>(`document.querySelectorAll("[data-composer-send-menu] kbd kbd").length`),
						phone ? 0 : 3,
						"the items' keys on a desktop, none on a touch screen",
					);
					await b.click(`[data-composer-send-menu] [data-composer-send-as="${item}"]`);
					assert.equal(await sentAs(text), item, `the menu's ${item}`);
					await b.wait(`document.querySelector("[data-composer-send-menu]") === null`);
					assert.equal((await field(w.world)).trim(), "", "the field emptied");
				}
			});

			it("no Send menu where no session is: nothing works there to steer", async () => {
				await w.show("&controlled=1&noSession=1");
				const b = w.world.page.browser;
				await w.world.shows("[data-composer] [data-message]");
				await b.type("[data-message]", "first message");
				await rightClick(w.world, "[data-composer-send]");
				await frames(b, 4);
				assert.equal(await w.world.gone("[data-composer-send-menu]"), true);
			});

			// Astra, round 2 (must 3): two refused sends came back in the reverse order.
			it("refused sends come back in the order they were sent, before what was written since", async () => {
				await w.show("&controlled=1");
				const b = w.world.page.browser;
				await w.world.shows("[data-composer] [data-message]");
				for (const text of ["first send", "second send"]) {
					await b.type("[data-message]", text);
					await b.click("[data-composer-send]");
					await b.wait(`window.answerSend?.[${JSON.stringify(text)}] !== undefined`);
				}
				await b.type("[data-message]", "third unsent");
				await b.evaluate(`window.answerSend["first send"](true)`);
				await b.evaluate(`window.answerSend["second send"](true)`);
				await b.wait(
					`["first send", "second send", "third unsent"].every((s) => document.querySelector("[data-message]").innerText.includes(s))`,
				);
				assert.match(
					await b.evaluate<string>(`document.querySelector("[data-message]").innerText`),
					/first send\s+second send\s+third unsent/,
				);
			});

			// Astra, round 2 recheck (item 3): refusals answered out of order came back in the order they were answered.
			it("refused sends come back in the order sent, also when answered out of order", async () => {
				await w.show("&controlled=1");
				const b = w.world.page.browser;
				await w.world.shows("[data-composer] [data-message]");
				for (const text of ["ONE", "TWO"]) {
					await b.type("[data-message]", text);
					await b.click("[data-composer-send]");
					await b.wait(`window.answerSend?.[${JSON.stringify(text)}] !== undefined`);
				}
				await b.type("[data-message]", "THREE");
				await b.evaluate("window.answerSend.TWO(true)");
				await b.wait(`document.querySelector("[data-message]").innerText.includes("TWO")`);
				await b.evaluate("window.answerSend.ONE(true)");
				await b.wait(`document.querySelector("[data-message]").innerText.includes("ONE")`);
				assert.equal(
					await b.evaluate(`document.querySelector("[data-message]").innerText.trim()`),
					"ONE\nTWO\nTHREE",
					"the refusals back in the order sent",
				);
			});

			/**
			 * Sends `first` and TWO through the controlled composer, types THREE, refuses `first`, types `typed` at the
			 * caret `caret` (a page script) puts, refuses TWO: the field's text then.
			 */
			const refusalsAroundEdit = async (
				first: string,
				caret: string,
				typed: string,
				edited: string,
			): Promise<string> => {
				await w.show("&controlled=1");
				const b = w.world.page.browser;
				await w.world.shows("[data-composer] [data-message]");
				for (const text of [first, "TWO"]) {
					await b.type("[data-message]", text);
					await b.click("[data-composer-send]");
					await b.wait(`window.answerSend?.[${JSON.stringify(text)}] !== undefined`);
				}
				await b.type("[data-message]", "THREE");
				await b.evaluate(`window.answerSend[${JSON.stringify(first)}](true)`);
				await b.wait(`document.querySelector("[data-message]").innerText.includes(${JSON.stringify(first)})`);
				await b.evaluate(caret);
				await b.call("Input.insertText", { text: typed });
				await b.wait(`document.querySelector("[data-message]").innerText.includes(${JSON.stringify(edited)})`);
				await b.evaluate("window.answerSend.TWO(true)");
				await b.wait(`document.querySelector("[data-message]").innerText.includes("TWO")`);
				return b.evaluate<string>(`document.querySelector("[data-message]").innerText.trim()`);
			};

			/** A page script putting the caret at the end of the field. */
			const atEnd = `(() => { const field = document.querySelector("[data-message]"); field.focus();
				const end = document.createRange(); end.selectNodeContents(field); end.collapse(false);
				getSelection().removeAllRanges(); getSelection().addRange(end); })()`;

			// Astra, round 2 recheck 2 (item 4): an edit between two refusals put the second before the first.
			it("an edit between refusals keeps them in the order sent", async () => {
				assert.equal(
					await refusalsAroundEdit("ONE", atEnd, "!", "THREE!"),
					"ONE\nTWO\nTHREE!",
					"an edit kept the refusals in the order sent",
				);
			});

			// Astra, round 2 recheck 3: an emoji in the first refused send lost its place (code points against UTF-16
			// units).
			it("a refused send with an emoji keeps its place across an edit", async () => {
				assert.equal(
					await refusalsAroundEdit("ONE🚀", atEnd, "!", "THREE!"),
					"ONE🚀\nTWO\nTHREE!",
					"an emoji kept the refusals in the order sent",
				);
			});

			// Opus, round 2 recheck 3: an edit of a refused send's own text makes it the person's; the next refusal goes
			// before.
			it("an edit of a refused send makes it the person's text: the next refusal goes before it, nothing twice", async () => {
				const afterOne = `(() => { const field = document.querySelector("[data-message]"); field.focus();
					const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT); let node;
					while ((node = walker.nextNode()) && !node.data.includes("ONE")); const at = document.createRange();
					at.setStart(node, node.data.indexOf("ONE") + 3); at.collapse(true); getSelection().removeAllRanges();
					getSelection().addRange(at); })()`;
				assert.equal(
					await refusalsAroundEdit("ONE", afterOne, "x", "ONEx"),
					"TWO\nONEx\nTHREE",
					"an edited refused send became the person's text",
				);
			});

			// Astra, round 2 (must 6): an open model list stayed open over the entry Back landed on.
			it("an open model list closes when the page goes Back; a pick gives the focus back to the text", async () => {
				const provider = await testModelProvider(
					w.world.page.server,
					{ workspace: w.world.team, by: w.world.page.as as Person },
					context,
				);
				await w.configure();
				await w.show();
				const b = w.world.page.browser;
				await b.wait(`document.querySelector("[data-composer-footer] [data-providers-model-trigger]") !== null`);
				try {
					await b.click("[data-composer-footer] [data-providers-model-trigger]");
					await b.click('[data-providers-models] [data-providers-model="faux-1"]');
					await b.wait(
						`document.querySelector("[data-composer-footer] [data-providers-model-trigger]").textContent.includes("faux-1")`,
					);
					// Ramiz's 5923e8a88: the focus goes back to the text, not on a touch screen (the keyboard would come
					// up).
					const focused = await b.evaluate<boolean>(
						`document.querySelector("[data-message]").contains(document.activeElement)`,
					);
					assert.equal(focused, !look.viewport.phone, "the focus after a pick");
					await b.evaluate(`history.pushState(null, "", "#elsewhere")`);
					await b.click("[data-composer-footer] [data-providers-model-trigger]");
					await w.world.shows("[data-providers-models]");
					await b.back();
					// The popover closes as the page goes back.
					await b.wait(`location.hash === ""`);
					await b.wait(`document.querySelector("[data-providers-models]") === null`);
					await b.wait(
						`document.querySelector("[data-composer-footer] [data-providers-model-trigger]").getAttribute("aria-expanded") !== "true"`,
					);
				} finally {
					await w.world.store((store, ctx) => store.remove({ workspace: w.world.team, thing: provider }, ctx));
				}
			});
		});
	}

	for (const look of LOOKS) {
		describe(`readers, ${look.name}`, () => {
			let kim: Awaited<ReturnType<typeof composerWorld>> | undefined;
			let leo: Awaited<ReturnType<typeof composerWorld>> | undefined;
			after(async () => {
				await closing(kim?.world);
				await closing(leo?.world);
			});

			it("Kim, a guest with Read only, reads and has no composer", async () => {
				kim = await composerWorld(look, "guest", "Kim");
				await kim.writer((probe) => probe.say({ text: "for Kim to read" }, context));
				await kim.show();
				await kim.world.page.browser.wait(`document.body.textContent.includes("for Kim to read")`);
				assert.equal(await kim.world.gone("[data-composer]"), true);
			});

			it("Leo, a Participant, writes and reads", async () => {
				leo = await composerWorld(look, "participant", "Leo");
				await leo.writer((probe) => probe.say({ text: "for Leo to read" }, context));
				await leo.show();
				await leo.world.page.browser.wait(`document.body.textContent.includes("for Leo to read")`);
				await leo.world.shows("[data-composer] [data-message]");
			});
		});
	}
});
