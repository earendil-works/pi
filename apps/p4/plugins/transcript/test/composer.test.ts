// The composer on a page (ERNDL-1267 test 14; `composer.tsx` and `session-composer.tsx`, the composer ported from p3's
// transcript plugin): Enter sends and Shift+Enter adds a line, an input method's Enter never sends (on a phone Enter
// adds a line and only Send sends); a refused send comes back with its reason above the field and its text in it; the
// draft is kept across a page load; a long paste goes in as a chip and is sent as its text; `@` suggests the
// workspace's people and inserts a mention; an answer's Quote quotes it into the composer; Stop takes Send's place only
// for a holder with Stop, only while the field is empty, and Escape stops a run; the model picker in the footer sets
// the main conversation's model for a holder of Configure, a refused pick says why beside it; no composer for a reader
// without Send (Kim, a guest: Read only); Leo, given Send alone, writes and reads.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import {
	BACKGROUND_CONTEXT as context,
	MAIN_CONVERSATION,
	type P4Principal,
	type Party,
	type Reference,
	type Source,
	TranscriptFeed,
	until,
	withTicks,
} from "@earendil-works/p4/v1";
import { SessionAgent } from "@earendil-works/p4/v1/server";
import {
	BROWSER_SKIP,
	DESKTOP,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import type { ConversationView } from "@earendil-works/p4/v1/worker";
import { ProbeProvider, TranscriptProbe } from "../../../test/plugins/transcript-probe/contract.ts";
import { AgentStore } from "../../sessions/store.ts";
import { gatedFrames, gateFrames, type PageWorld, pageWorld, releaseFrames } from "../../things/test/page-world.ts";
import { frames } from "./page-tools.ts";

const PROBE = fileURLToPath(new URL("../../../test/plugins/transcript-probe/", import.meta.url));

/** A person, as the test model provider is made by one. */
type Person = Extract<P4Principal, { kind: "person" }>;

/** Who makes the sessions: the test. */
const BY: Source = { kind: "plugin", plugin: "test" };

const LOOKS: readonly { readonly name: string; readonly viewport: Viewport; readonly scheme: "light" | "dark" }[] = [
	{ name: "phone", viewport: PHONE, scheme: "light" },
	{ name: "desktop", viewport: DESKTOP, scheme: "dark" },
];

/** A world as `role`, a session in Team and its agent thing; the probe's page open on it. */
async function composerWorld(look: (typeof LOOKS)[number], role: "member" | "guest", name: string) {
	const world = await pageWorld({
		plugins: [PROBE, TEST_MODEL_PROVIDER],
		viewport: look.viewport,
		colorScheme: look.scheme,
		role,
		name,
	});
	await world.recordFrames();
	const session = await world.store((store, ctx) =>
		store.makeWorkspace(
			{ kind: "sessions.session", workspace: world.team, name: "Deploy fix", input: {}, by: BY },
			ctx,
		),
	);
	const agent = await world.page.server.host.root(
		async (ctx) => (await ctx.get(SessionAgent, { session, caller: world.caller })).answer.value!.agent,
		context,
	);
	const tick = (party: Party, tick: string, gives: boolean) =>
		world.tick(agent, tick, { party, workspace: session, gives });
	const writer = <T>(fn: (probe: Reference<typeof TranscriptProbe>) => Promise<T>) =>
		world.page.server.host.root(async (ctx) => fn(await ctx.get(TranscriptProbe, { session })), context);
	const at = `/probe?session=${session}`;
	return {
		world,
		session,
		agent,
		tick,
		writer,
		// The draft is kept on the device (localStorage, beside the page's sign-in): each case starts from an empty one.
		show: async (query = "") => {
			await world.page.open(`${at}${query}`);
			await world.page.browser.evaluate(
				`for (const key of Object.keys(localStorage)) if (key.startsWith("p4.transcript.composer.")) localStorage.removeItem(key)`,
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

/** Whether session `session`'s main conversation has a run going on (`pi.live.run`), read as the server. */
function runGoesOn(world: PageWorld, session: string): Promise<boolean> {
	return world.page.server.host.root(async (ctx) => {
		const feed = withTicks(await ctx.get(TranscriptFeed, { session, conversation: MAIN_CONVERSATION }), "read")!;
		const view = (await until(feed.view, (value) => value !== null, ctx)) as ConversationView;
		return (view.docs["pi.live"] as { run?: unknown } | undefined)?.run !== undefined;
	}, context);
}

/** The main conversation's own model on agent thing `agent`, as the agent thing's store has it. */
async function mainModel(world: PageWorld, agent: string): Promise<unknown> {
	return world.page.server.host.root(async (ctx) => {
		const store = await ctx.get(AgentStore, {});
		const { items } = await store.settings.of.page({ agent }, 100, ctx);
		return items.find((row) => row.conversation === MAIN_CONVERSATION)?.model;
	}, context);
}

/** Waits until agent thing `agent`'s main conversation's own model is `expected` (looked at once a frame, 600 times). */
async function modelBecomes(world: PageWorld, agent: string, expected: unknown): Promise<void> {
	for (let tries = 0; tries < 600; tries++) {
		if (isDeepStrictEqual(await mainModel(world, agent), expected)) return;
		await frames(world.page.browser, 1);
	}
	assert.deepEqual(await mainModel(world, agent), expected, "the main conversation's model");
}

/** The model of session `session`'s last answer, as its entries have it. */
async function lastAnswerModel(world: PageWorld, session: string): Promise<string | undefined> {
	return world.page.server.host.root(async (ctx) => {
		const feed = withTicks(await ctx.get(TranscriptFeed, { session, conversation: MAIN_CONVERSATION }), "read")!;
		const { items } = await feed.entries({ limit: 50, order: "descending" }, ctx);
		// The newest answer: the assistant entry of the highest id in the newest page.
		let newest: { id: number; model?: string } | undefined;
		for (const item of items as { id: number; model?: { role: string; model?: string }[] }[]) {
			const message = item.model?.[0];
			if (message?.role === "assistant" && (newest === undefined || item.id > newest.id))
				newest = { id: item.id, model: message.model };
		}
		return newest?.model;
	}, context);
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

/** The composer's text. */
const field = (world: PageWorld) => world.page.browser.text("[data-message]");

describe("the composer", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS) {
		describe(`${look.name}, ${look.scheme}`, () => {
			let w: Awaited<ReturnType<typeof composerWorld>>;
			before(async () => {
				w = await composerWorld(look, "member", "Anna");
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

			it("Stop only with Stop, while the agent works and the field is empty; Escape stops", async () => {
				await w.show();
				await w.world.shows("[data-composer] [data-message]");
				await w.writer((probe) => probe.busy({ on: true }, context));
				await w.world.page.browser.wait(`document.querySelector("[data-composer-send]") !== null`);
				assert.equal(await w.world.gone("[data-composer-stop]"), true, "no Stop without the tick");
				await w.tick(w.world.party, "stop", true);
				await w.world.shows("[data-composer-stop]");
				await w.world.page.browser.type("[data-message]", "a steer");
				await w.world.shows("[data-composer-send]");
				assert.equal(await w.world.gone("[data-composer-stop]"), true, "Send while something is written");
				await w.writer((probe) => probe.busy({ on: false }, context));
			});

			it("Escape stops a run (the probe's model answers only once its run is aborted)", async () => {
				const provider = await w.world.store((store, ctx) =>
					store.make(
						{ kind: ProbeProvider.name, name: "Probe models", workspace: w.world.team, input: {}, by: BY },
						ctx,
					),
				);
				const running = await w.world.store((store, ctx) =>
					store.makeWorkspace(
						{
							kind: "sessions.session",
							workspace: w.world.team,
							name: "Running",
							input: { model: null, location: null },
							by: BY,
						},
						ctx,
					),
				);
				const agent = await w.world.page.server.host.root(
					async (ctx) =>
						(await ctx.get(SessionAgent, { session: running, caller: w.world.caller })).answer.value!.agent,
					context,
				);
				// The probe's provider is no model provider the providers plugin lists (its part gives it to the harness):
				// its model is chosen in the agent thing's store, past the check of offered models (as the sessions
				// plugin's walk).
				await w.world.page.server.host.root(
					async (ctx) =>
						(await ctx.get(AgentStore, {})).setModel(
							{ agent, model: { provider, model: "m1", thinking: "off" } },
							ctx,
						),
					context,
				);
				await w.world.tick(agent, "stop", { party: w.world.party, workspace: running, gives: true });
				await w.world.page.open(`/probe?session=${running}`);
				await w.world.page.browser.type("[data-message]", "run until stopped");
				await w.world.page.browser.click("[data-composer-send]");
				await w.world.shows("[data-composer-stop]");
				// Ramiz's 0aadb2233 (p3): messages sent while the agent works are queued, faded, with no time; the last of a
				// run queued the same way carries the run's note.
				for (const text of ["queued one", "queued two"]) {
					await w.world.page.browser.type("[data-message]", text);
					await w.world.page.browser.click("[data-composer-send]");
					await w.world.page.browser.wait(`document.body.textContent.includes(${JSON.stringify(text)})`);
				}
				const queued = await w.world.page.browser.evaluate<{ text: string; time: boolean }[]>(
					`[...document.querySelectorAll("[data-transcript-user]")].filter((row) => row.textContent.includes("queued")).map((row) => ({ text: row.textContent, time: row.querySelector("time") !== null }))`,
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

			it("the pickers set the main conversation's model for a holder of Configure; a refused pick says why", async () => {
				const provider = await testModelProvider(
					w.world.page.server,
					{ workspace: w.world.team, by: w.world.page.as as Person },
					context,
				);
				await w.show();
				// Without Configure the pickers show the choice, disabled.
				await w.world.shows("[data-composer-footer] [data-composer-model][data-disabled]");
				await w.tick(w.world.party, "configure", true);
				await w.world.page.browser.wait(
					`document.querySelector("[data-composer-model]")?.hasAttribute("data-disabled") === false`,
				);
				await w.world.page.browser.click("[data-composer-model]");
				await w.world.page.browser.click('[data-composer-model-item="faux-1"]');
				await w.world.page.browser.wait(
					`document.querySelector("[data-composer-model]")?.textContent.includes("faux-1")`,
				);
				await modelBecomes(w.world, w.agent, { provider, model: "faux-1", thinking: "medium" });
				// Held on the wire until the provider is gone: the server refuses a model no longer offered; the pick
				// showed at once, and the previous choice comes back with a notice above the field.
				await gateFrames(w.world.page, '"faux-thinking"');
				await w.world.page.browser.click("[data-composer-model]");
				await w.world.page.browser.click('[data-composer-model-item="faux-thinking"]');
				await w.world.page.browser.wait(
					`document.querySelector("[data-composer-model]")?.textContent.includes("faux-thinking")`,
				);
				await gatedFrames(w.world.page);
				await w.world.store((store, ctx) => store.unlink({ workspace: w.world.team, thing: provider }, ctx));
				await releaseFrames(w.world.page);
				await w.world.shows('[data-composer] [data-notice="negative"]');
				assert.match(await w.world.page.browser.text('[data-composer] [data-notice="negative"]'), /faux-thinking/);
				// The previous choice shows again on the trigger.
				await w.world.page.browser.wait(
					`document.querySelector("[data-composer-model]")?.textContent.includes("faux-1") && !document.querySelector("[data-composer-model]").textContent.includes("faux-thinking")`,
				);
				assert.deepEqual(await mainModel(w.world, w.agent), { provider, model: "faux-1", thinking: "medium" });
			});

			/** A test model provider in Team, Configure for the person, the probe page open at `query`: its pickers. */
			const pickers = async (query = "") => {
				const provider = await testModelProvider(
					w.world.page.server,
					{ workspace: w.world.team, by: w.world.page.as as Person },
					context,
				);
				await w.tick(w.world.party, "configure", true);
				await w.show(query);
				await w.world.page.browser.wait(
					`document.querySelector("[data-composer-model]")?.hasAttribute("data-disabled") === false`,
				);
				const b = w.world.page.browser;
				let dropped = false;
				return {
					provider,
					b,
					/** Picks model `id` in the first composer's model list. */
					pick: async (id: string) => {
						await b.click("[data-composer-model]");
						await b.click(`[data-composer-model-item="${id}"]`);
						await b.wait(`document.querySelector("[data-composer-model]").textContent.includes("${id}")`);
					},
					/** Sends `text` from the composer in `scope` (the first one: ""). */
					send: async (text: string, scope = "") => {
						await b.type(`${scope} [data-message]`.trim(), text);
						await b.click(`${scope} [data-composer-send]`.trim());
						await b.wait(
							`document.querySelector(${JSON.stringify(`${scope} [data-message]`.trim())}).textContent.trim() === ""`,
						);
					},
					/**
					 * Unlinks the provider (once: the server refuses its models from now), then lets any held frames go (a case
					 * that failed may have left some).
					 */
					drop: async () => {
						if (!dropped) {
							dropped = true;
							await w.world.store((store, ctx) =>
								store.unlink({ workspace: w.world.team, thing: provider }, ctx),
							);
						}
						await releaseFrames(w.world.page);
					},
				};
			};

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

			// Astra, round 2 recheck (item 2a): a second tab put a send still waiting in the first back in the draft; once
			// the first sent it, it stayed in the draft as unsent.
			it("a second tab leaves a send still waiting in the first alone", async () => {
				const { b, pick, send, drop } = await pickers();
				try {
					await gateFrames(w.world.page, '"faux-thinking"');
					await pick("faux-thinking");
					await gatedFrames(w.world.page);
					await send("unique message");
					// Another tab of the page while the first document lives (opened by a click: a script may open windows then).
					await b.evaluate(
						`document.querySelector("[data-probe-hide]").addEventListener("click", () => { window.otherTab = window.open(location.href, "_blank"); }, { once: true })`,
					);
					await b.click("[data-probe-hide]");
					await b.wait(`window.otherTab?.document.querySelector("[data-message]") != null`);
					// The other tab's draft looked for waiting sends (a Web Lock query) when it opened; one more query there
					// answers after that one (the lock manager answers in order). This tab is in the background now: no frames.
					await b.evaluate("window.otherTab.navigator.locks.query().then(() => true)");
					const other = await b.evaluate<string>(
						`window.otherTab.document.querySelector("[data-message]").innerText`,
					);
					assert.ok(!other.includes("unique message"), `the other tab took it into its draft: ${other}`);
					await b.evaluate("window.otherTab.close()");
					await b.call("Page.bringToFront");
					await releaseFrames(w.world.page);
					await b.click("[data-probe-hide]");
					await b.wait(
						`[...document.querySelectorAll("[data-transcript-user]")].some((row) => row.innerText.includes("unique message"))`,
					);
					await w.reload();
					await w.world.shows("[data-message]");
					await b.evaluate("navigator.locks.query().then(() => true)");
					await frames(b, 4);
					const draft = await b.evaluate<string>(`document.querySelector("[data-message]").innerText`);
					assert.ok(!draft.includes("unique message"), `sent, and also back in the draft: ${draft}`);
				} finally {
					await drop();
				}
			});

			// Astra, round 2 recheck (item 2b): near the storage quota, moving a saved draft to a waiting send needed a second
			// copy, and the draft was lost.
			it("near the storage quota a sent draft still comes back after a page load", async () => {
				const { b, pick, drop } = await pickers();
				try {
					await gateFrames(w.world.page, '"faux-thinking"');
					await pick("faux-thinking");
					await gatedFrames(w.world.page);
					await b.evaluate(`localStorage.setItem("test-filler", "x".repeat(4_600_000))`);
					await b.click("[data-message]");
					await b.call("Input.insertText", { text: "a".repeat(400_000) });
					assert.equal(
						await b.evaluate(`Object.values(localStorage).some((value) => value.includes("a".repeat(400000)))`),
						true,
						"the draft was saved",
					);
					await b.click("[data-composer-send]");
					await b.wait(`document.querySelector("[data-message]").textContent.trim() === ""`);
					await b.type("[data-message]", "new draft");
					await w.reload();
					await w.world.shows("[data-message]");
					// The draft looks for waiting sends (a Web Lock query) once it is read; one more query answers after it.
					await b.evaluate("navigator.locks.query().then(() => true)");
					await frames(b, 4);
					const length = await b.evaluate<number>(`document.querySelector("[data-message]").innerText.length`);
					assert.ok(length >= 400_000, `the sent draft is back after the page load (${length} characters)`);
				} finally {
					await b.evaluate(`localStorage.removeItem("test-filler")`);
					await drop();
				}
			});

			// Astra, round 2 (must 1): a pick made after Send was written before that send went out.
			it("a pick made after Send waits behind it: the message goes to the model picked before it", async () => {
				const { provider, b, pick, send, drop } = await pickers();
				try {
					await gateFrames(w.world.page, '"faux-thinking"');
					await pick("faux-thinking");
					await gatedFrames(w.world.page);
					await send("send to thinking");
					await pick("faux-1");
					await releaseFrames(w.world.page);
					await modelBecomes(w.world, w.agent, { provider, model: "faux-1", thinking: "medium" });
					// The answer to the message came from the model picked before it.
					for (let tries = 0; tries < 600 && (await lastAnswerModel(w.world, w.session)) === "m1"; tries++)
						await frames(b, 1);
					assert.equal(await lastAnswerModel(w.world, w.session), "faux-thinking");
				} finally {
					await drop();
				}
			});

			// Astra, round 2 (must 1, two placements): a send in a second composer of the draft went past the first's pick.
			it("two placements of one conversation share its order: a send waits for the other's pick, refused with it", async () => {
				const { b, pick, send, drop } = await pickers("&twins=1");
				try {
					await pick("faux-1");
					await gateFrames(w.world.page, '"faux-thinking"');
					await pick("faux-thinking");
					await gatedFrames(w.world.page);
					await send("wait for pick", "[data-second-composer]");
					await drop();
					await releaseFrames(w.world.page);
					await w.world.shows('[data-composer] [data-notice="negative"]');
					await b.wait(`document.querySelector("[data-message]").innerText.includes("wait for pick")`);
					assert.equal(
						(await b.text("[data-transcript]")).includes("wait for pick"),
						false,
						"sent although the pick before it was refused",
					);
				} finally {
					await drop();
				}
			});

			// Astra, round 2 (must 2): a page load lost a message waiting on a pick (the draft was dropped at Send).
			it("a message waiting on a pick comes back in the draft after a page load", async () => {
				const { b, pick, send, drop } = await pickers();
				try {
					await gateFrames(w.world.page, '"faux-thinking"');
					await pick("faux-thinking");
					await gatedFrames(w.world.page);
					await send("important unsent draft");
					await w.reload();
					await w.world.shows("[data-composer] [data-message]");
					await b.wait(`document.querySelector("[data-message]").innerText.includes("important unsent draft")`);
				} finally {
					await drop();
				}
			});

			// Astra, round 2 (must 3): two refused sends came back in the reverse order.
			it("refused sends come back in the order they were sent, before what was written since", async () => {
				const { b, pick, send, drop } = await pickers();
				try {
					await gateFrames(w.world.page, '"faux-thinking"');
					await pick("faux-thinking");
					await gatedFrames(w.world.page);
					await send("first send");
					await send("second send");
					await b.type("[data-message]", "third unsent");
					await drop();
					await releaseFrames(w.world.page);
					await b.wait(
						`["first send", "second send", "third unsent"].every((s) => document.querySelector("[data-message]").innerText.includes(s))`,
					);
					assert.match(
						await b.evaluate<string>(`document.querySelector("[data-message]").innerText`),
						/first send\s+second send\s+third unsent/,
					);
				} finally {
					await drop();
				}
			});

			// Opus, round 2 (should 5): a send waiting on a refused pick, then the next send.
			it("a send waiting on a refused pick comes back with the pick's notice only; the next send goes", async () => {
				const { b, pick, send, drop } = await pickers();
				try {
					await pick("faux-1");
					await gateFrames(w.world.page, '"faux-thinking"');
					await pick("faux-thinking");
					await gatedFrames(w.world.page);
					await send("waited text");
					await b.type("[data-message]", "next draft");
					await w.tick(w.world.party, "configure", false);
					await releaseFrames(w.world.page);
					await w.world.shows('[data-composer] [data-notice="negative"]');
					await b.wait(`document.querySelector("[data-message]").innerText.includes("waited text")`);
					assert.match(await field(w.world), /waited text\s*next draft/);
					assert.equal(
						await b.evaluate(`document.querySelectorAll('[data-composer] [data-notice="negative"]').length`),
						1,
					);
					await b.click("[data-composer-send]");
					await b.wait(
						`[...document.querySelectorAll("[data-transcript-user]")].some((row) => row.innerText.includes("waited text"))`,
					);
				} finally {
					await drop();
				}
			});

			// Astra, round 2 (must 6): an open model list stayed open over the entry Back landed on.
			it("an open model list closes when the page goes Back; a pick gives the focus back to the text", async () => {
				const { b, pick, drop } = await pickers();
				try {
					await pick("faux-1");
					// Ramiz's 5923e8a88: the focus goes back to the text, not on a touch screen (the keyboard would come up).
					const focused = await b.evaluate<boolean>(
						`document.querySelector("[data-message]").contains(document.activeElement)`,
					);
					assert.equal(focused, !look.viewport.phone, "the focus after a pick");
					await b.evaluate(`history.pushState(null, "", "#elsewhere")`);
					await b.click("[data-composer-model]");
					await w.world.shows("[data-composer-models]");
					await b.back();
					await b.wait(`location.hash === ""`);
					await b.wait(`document.querySelector("[data-composer-model]").getAttribute("aria-expanded") !== "true"`);
				} finally {
					await drop();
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

			it("Leo, given Send alone, writes and reads", async () => {
				leo = await composerWorld(look, "member", "Leo");
				await leo.tick({ kind: "everyone" }, "read", false);
				await leo.tick({ kind: "everyone" }, "send", false);
				await leo.tick(leo.world.party, "send", true);
				await leo.writer((probe) => probe.say({ text: "for Leo to read" }, context));
				await leo.show();
				await leo.world.page.browser.wait(`document.body.textContent.includes("for Leo to read")`);
				await leo.world.shows("[data-composer] [data-message]");
			});
		});
	}
});
