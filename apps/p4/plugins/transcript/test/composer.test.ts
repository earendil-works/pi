// The composer on a page (ERNDL-1267 test 14; `composer.tsx` and `session-composer.tsx`): Enter sends and Shift+Enter
// adds a line, an input method's Enter never sends; a refused send comes back with its reason above the field and its
// text in it; Stop takes Send's place only for a holder with Stop, only while the field is empty, and Escape stops a
// run;
// no composer for a reader without Send (Kim, a guest: Read only); Leo, given Send alone, writes and reads.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	MAIN_CONVERSATION,
	type Party,
	type Reference,
	type Source,
	TranscriptFeed,
	until,
	withTicks,
} from "@earendil-works/p4/v1";
import { SessionAgent } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import type { ConversationView } from "@earendil-works/p4/v1/worker";
import { ProbeProvider, TranscriptProbe } from "../../../test/plugins/transcript-probe/contract.ts";
import { AgentStore } from "../../sessions/store.ts";
import { type PageWorld, pageWorld } from "../../things/test/page-world.ts";
import { frames } from "./page-tools.ts";

const PROBE = fileURLToPath(new URL("../../../test/plugins/transcript-probe/", import.meta.url));

/** Who makes the sessions: the test. */
const BY: Source = { kind: "plugin", plugin: "test" };

const LOOKS: readonly { readonly name: string; readonly viewport: Viewport; readonly scheme: "light" | "dark" }[] = [
	{ name: "phone", viewport: PHONE, scheme: "light" },
	{ name: "desktop", viewport: DESKTOP, scheme: "dark" },
];

/** A world as `role`, a session in Team and its agent thing; the probe's page open on it. */
async function composerWorld(look: (typeof LOOKS)[number], role: "member" | "guest", name: string) {
	const world = await pageWorld({ plugins: [PROBE], viewport: look.viewport, colorScheme: look.scheme, role, name });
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
	return { world, session, agent, tick, writer, show: () => world.page.open(`/probe?session=${session}`) };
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
	for (const type of ["rawKeyDown", "keyUp"] as const) {
		await world.page.browser.call("Input.dispatchKeyEvent", {
			type,
			key: "Enter",
			code: "Enter",
			windowsVirtualKeyCode: 13,
			modifiers: 8,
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
				await w.world.page.browser.wait(
					`document.querySelector("[data-transcript-user]")?.textContent.includes("hello agent")`,
				);
				assert.equal((await field(w.world)).trim(), "");
				await w.world.page.browser.type("[data-message]", "first line");
				await shiftEnter(w.world);
				await w.world.page.browser.call("Input.insertText", { text: "second line" });
				assert.match(await field(w.world), /first line\s*second line/);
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
				await w.world.page.browser.enter();
				await w.world.shows("[data-composer] [data-transcript-notice]");
				assert.ok((await field(w.world)).length >= 1_000_001, "the text came back");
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
				await w.world.page.browser.enter();
				await w.world.shows("[data-composer-stop]");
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
