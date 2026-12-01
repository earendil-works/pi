// The page hooks' browser tests' world (`thing-page.test.ts`, `names.test.ts`, `texts.test.ts`,
// `contract.web.test.ts`, `test/web.test.ts`, the notes rows in `plugins/notes/test/notes-view.test.ts`): a test server
// with the hooks probe (`test/plugins/hooks-probe/`) and the things fixtures (`Locate` for `ThingPart`), the chrome left
// out; a workspace Team right below Pi with the page's person, Anna, put in, and Secret beside it, which she is not in.
// It records every frame the page's links send, from the first document on, with `page-world.ts`'s recorder, whose gate
// holds back the frames from the first one naming a text until the test lets them go (`gate`, `release`): a hold so
// held stays loading on the page for as long as the test needs, with no timing of its own. With `scheduleLongTimers`
// the page's long timers (10 s and more: a lingering reference's release) wait for the test to fire them. The hooks are
// logic, so the world runs at one look (DESKTOP, light) unless a case names another (testing.md, "Every case").

import assert from "node:assert/strict";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type LocateAnswer,
	type Reference,
	type Source,
} from "@earendil-works/p4/v1";
import { ServerRuntime, SignIns } from "@earendil-works/p4/v1/server";
import { DESKTOP, type OpenedPage, openPage, type Viewport } from "@earendil-works/p4/v1/testing";
import { BellKind } from "../../../test/plugins/hooks-probe/contract.ts";
import { Fixtures } from "../../../test/plugins/things-fixtures/contract.ts";
import { eventually } from "../../../test/until.ts";
import { ThingsStore } from "../contract.server.ts";
import {
	gatedFrames,
	gateFrames,
	heldFrames,
	recordFrames,
	releaseFrames,
	type SentFrame,
	type SentHold,
	sentFrames,
	sentHolds,
	thingRow,
} from "./page-world.ts";

/** Who writes the world's rows. */
export const BY: Source = { kind: "plugin", plugin: "test" };

/** One of the page's long timers as the test's scheduler keeps it: its delay, and whether it is armed, cleared or fired. */
export type LongTimer = { readonly id: number; readonly ms: number; readonly state: "armed" | "cleared" | "fired" };

/** A hooks test's world. */
export type HooksWorld = {
	readonly page: OpenedPage;
	readonly pi: string;
	readonly team: string;
	readonly secret: string;
	/** Anna's person id. */
	readonly anna: string;
	/** Runs `write` with the things store, as the server. */
	store<T>(write: (store: Reference<typeof ThingsStore>, ctx: Context) => Promise<T>): Promise<T>;
	/** Makes a bell named `name` in `workspace` (Team by default); Anna is given the ticks `ticks` on it in Team. */
	bell(options?: { readonly workspace?: string; readonly ticks?: readonly string[] }): Promise<string>;
	/** Gives (or with `gives` false withholds) Anna tick `tick` on `thing` in Team. */
	tick(thing: string, tick: string, gives?: boolean): Promise<void>;
	/** Sets what `Locate` answers Anna for `thing` in `workspace`: a let-in row of kind `kind` (the bell by default). */
	locate(workspace: string, thing: string, kind?: string): Promise<void>;
	/** Opens the probe `probe` with its params. */
	probe(probe: string, params?: Readonly<Record<string, string>>): Promise<void>;
	/** Waits until `selector` matches. */
	shows(selector: string): Promise<void>;
	/** Whether `selector` matches nothing now (assert it only after a wait for what would have shown it). */
	gone(selector: string): Promise<boolean>;
	/** Evaluates `expression` in the page. */
	value<T>(expression: string): Promise<T>;
	/** Holds back every frame from the first one naming `text` on, until `release`. */
	gate(text: string): Promise<void>;
	/** Waits until a frame is held back. */
	gated(): Promise<void>;
	/** The frames held back now, in order. */
	held(): Promise<readonly SentFrame[]>;
	/** Sends the frames held back, in order, and holds back no more; with `count`, only the first `count` of them. */
	release(count?: number): Promise<void>;
	/** The holds the page sent (the ones let go), in order. */
	holds(): Promise<readonly SentHold[]>;
	/** The ids of the holds the page released, in order. */
	releases(): Promise<readonly number[]>;
	/** Waits until the page released hold `id`. */
	released(id: number): Promise<void>;
	/**
	 * From the next document on, the page's timers of 10 s and more are the test's: armed, never run until `fire`;
	 * shorter ones run as ever.
	 */
	scheduleLongTimers(): Promise<void>;
	/** The page's long timers so far, in the order armed. */
	longTimers(): Promise<readonly LongTimer[]>;
	/** Runs the armed long timer `id` now. */
	fire(id: number): Promise<void>;
	/** Closes the page's links as a revoke would (`ServerRuntime.closeLinks` of its sign-in): the page reconnects. */
	dropLinks(): Promise<void>;
	close(): Promise<void>;
};

/**
 * Asserts the page logged no error and the server reported none, then closes the world, also when an assertion fails
 * (a case's `afterEach`).
 */
export async function closeChecked(w: HooksWorld): Promise<void> {
	try {
		assert.deepEqual(w.page.browser.errors, []);
		assert.deepEqual(w.page.server.errors, []);
	} finally {
		await w.close();
	}
}

/**
 * Takes the page's logged errors that are the language's reports (`chord page: { kind: messages, report }`: a text
 * found further down its language's chain is reported), asserting there are `count` of them and nothing else.
 */
export function takeMessageReports(w: HooksWorld, count: number): void {
	const logged = w.page.browser.errors.splice(0);
	assert.equal(logged.length, count, logged.join("\n"));
	for (const line of logged) assert.match(line, /^chord page: Object \{ kind: messages, report: Object \}$/);
}

/** A world whose page is signed in as Anna, with the plugins `plugins` and the built-ins `leaveOut` left out besides. */
export async function hooksWorld(
	options: {
		readonly plugins?: readonly string[];
		readonly leaveOut?: readonly string[];
		readonly viewport?: Viewport;
		readonly colorScheme?: "light" | "dark";
	} = {},
): Promise<HooksWorld> {
	let pi = "";
	let team = "";
	let secret = "";
	const page = await openPage(
		{
			plugins: ["test/plugins/hooks-probe", "test/plugins/things-fixtures", ...(options.plugins ?? [])],
			leaveOut: ["chrome", ...(options.leaveOut ?? [])],
			viewport: options.viewport ?? DESKTOP,
			colorScheme: options.colorScheme,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await rctx.get(ThingsStore, {});
					pi = (await store.workspaces.children.page({ parent: "" }, 1, ctx)).items[0]!.workspace;
					const make = (name: string) =>
						store.makeWorkspace({ kind: "things.plain", workspace: pi, name, input: {}, by: BY }, ctx);
					team = await make("Team");
					secret = await make("Secret");
					const id = await store.createPerson({ name: "Anna", madeBy: BY }, ctx);
					await store.putParty({ workspace: team, party: { kind: "person", person: id }, source: BY }, ctx);
					return { kind: "person", id, name: "Anna" } as const;
				}, ctx),
		},
		context,
	);
	await recordFrames(page);
	const anna = page.as.id;
	const store: HooksWorld["store"] = (write) =>
		page.server.host.root(async (ctx) => write(await ctx.get(ThingsStore, {}), ctx), context);
	const tick: HooksWorld["tick"] = async (thing, name, gives = true) => {
		await store((s, ctx) =>
			s.setTicks(
				{
					source: BY,
					ticks: [{ workspace: team, thing, party: { kind: "person", person: anna }, tick: name, gives }],
				},
				ctx,
			),
		);
	};
	const value = <T>(expression: string) => page.browser.evaluate<T>(expression);
	return {
		page,
		pi,
		team,
		secret,
		anna,
		store,
		tick,
		bell: async ({ workspace = team, ticks = [] } = {}) => {
			const thing = await store((s, ctx) =>
				s.make({ kind: BellKind.name, name: "Bell", workspace, input: {}, by: BY }, ctx),
			);
			for (const name of ticks) await tick(thing, name);
			return thing;
		},
		locate: (workspace, thing, kind = BellKind.name) => {
			const params = { workspace, thing, person: "", group: "", under: "" };
			const answer: LocateAnswer = {
				kind: "ready",
				placement: "here",
				path: [],
				row: thingRow(thing, "Bell", { kind }),
			};
			return page.server.host.root(async (ctx) => {
				await (await ctx.get(Fixtures, {})).locate(
					{ list: "things.locate", params, caller: `person:${anna}`, answer },
					ctx,
				);
			}, context);
		},
		probe: (probe, params = {}) => page.open(`/w/${team}?${new URLSearchParams({ probe, ...params }).toString()}`),
		shows: (selector) => page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`),
		gone: (selector) => value(`document.querySelector(${JSON.stringify(selector)}) === null`),
		value,
		gate: (text) => gateFrames(page, text),
		gated: () => gatedFrames(page),
		held: () => heldFrames(page),
		release: (count) => releaseFrames(page, count),
		holds: () => sentHolds(page),
		releases: async () => (await sentFrames(page)).flatMap((frame) => (frame.kind === "release" ? [frame.id] : [])),
		released: async (id) => {
			// The page's own frames: no watchable on the server shows what a client released.
			await eventually(
				() => sentFrames(page),
				(frames) => frames.some((frame) => frame.kind === "release" && frame.id === id),
			).catch(() => {
				throw new Error(`the page never released hold ${id}`);
			});
		},
		scheduleLongTimers: async () => {
			await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: LONG_TIMERS });
		},
		longTimers: () => value<LongTimer[]>("window.longTimers.map(({ id, ms, state }) => ({ id, ms, state }))"),
		fire: (id) => value(`window.fireLongTimer(${id})`),
		dropLinks: async () => {
			const signIn = await page.server.host.root(
				async (ctx) =>
					(await (await ctx.get(SignIns, {})).rows.ofPerson.page({ person: anna }, 10, ctx)).items[0]!.id,
				context,
			);
			(await page.server.host.registry(ServerRuntime, context)).value.closeLinks(signIn);
		},
		close: () => page.close(context),
	};
}

/**
 * What the page runs before its own scripts with `scheduleLongTimers`: `setTimeout` of 10 s and more keeps the timer in
 * `window.longTimers` (cleared by `clearTimeout`, run by `fireLongTimer(id)`), shorter ones run as ever.
 */
const LONG_TIMERS = `window.longTimers = [];
const realSet = window.setTimeout.bind(window);
const realClear = window.clearTimeout.bind(window);
let nextTimer = 1e9;
window.setTimeout = (fn, ms = 0, ...args) => {
	if (ms < 10000) return realSet(fn, ms, ...args);
	const timer = { id: nextTimer++, ms, fn, args, state: "armed" };
	window.longTimers.push(timer);
	return timer.id;
};
window.clearTimeout = (id) => {
	const timer = window.longTimers.find((t) => t.id === id);
	if (timer === undefined) return realClear(id);
	if (timer.state === "armed") timer.state = "cleared";
};
window.fireLongTimer = (id) => {
	const timer = window.longTimers.find((t) => t.id === id && t.state === "armed");
	if (timer === undefined) throw new Error("no armed long timer " + id);
	timer.state = "fired";
	timer.fn(...timer.args);
};`;
