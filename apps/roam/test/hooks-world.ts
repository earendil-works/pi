// The page hooks' browser tests' world (`thing-page.test.ts`, `names.test.ts`, `texts.test.ts`, `test/web.test.ts`,
// `hook-identity.test.ts`, `hook-fresh.test.ts`, `plugins/markdown-documents/test/document-view.test.ts`): a test
// server with the hooks probe (`test/plugins/hooks-probe/`), the chrome left out; a workspace Team right below Pi where
// Anna is an Editor, and Secret beside it, where she has no role; the page signed in as Anna, or as the machine's owner
// (`owner`); the things the cases make there are the real store's, which the World serves (`Locate` for `ThingPart`:
// where Anna sees a thing, its kind). It records every frame the page's links send, from the first document on, with
// `page-world.ts`'s recorder, whose gate holds back the frames from the first one naming a text until the test lets
// them go (`gate`, `release`): a hold so held stays loading on the page for as long as the test needs, with no timing
// of its own. With `scheduleLongTimers` the page's long timers (10 s and more: a lingering reference's release) wait
// for the test to fire them. The hooks are logic, so the world runs at one look (DESKTOP, light) unless a case names
// another (testing.md, "UI tests").

import assert from "node:assert/strict";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type PersonId,
	type Role,
	type Rung,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import {
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	Place,
	TEST_PLACES,
	type TestThings,
	thingsStore,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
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
} from "./page-tools.ts";
import { BellKind } from "./plugins/hooks-probe/contract.ts";
import { BY } from "./things/kind-server.ts";
import { eventually } from "./until.ts";

/** One of the page's long timers as the test's scheduler keeps it: its delay, and whether armed, cleared or fired. */
export type LongTimer = { readonly id: number; readonly ms: number; readonly state: "armed" | "cleared" | "fired" };

/** A hooks test's world. */
export type HooksWorld = {
	readonly page: OpenedPage;
	readonly pi: WorkspaceId;
	readonly team: WorkspaceId;
	readonly secret: string;
	/** Anna's person id. */
	readonly anna: PersonId;
	/** Runs `write` with the things store, as the server. */
	store<T>(write: (store: TestThings, ctx: Context) => Promise<T>): Promise<T>;
	/**
	 * Makes a bell in `workspace` (Team by default); in Team Anna gets a row on it, `role` (Viewer by default: neither
	 * tick; Participant: Pull; Editor: Hear and Pull).
	 */
	bell(options?: { readonly workspace?: WorkspaceId; readonly role?: Rung }): Promise<string>;
	/** Sets Anna's row on `thing` in Team to `role` (`none` included). */
	role(thing: ThingId, role: Role): Promise<void>;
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
		// The page hides: what its mounted components read and never used is reported before the look at the errors.
		await w.page.browser.leave();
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

/**
 * A world whose page is signed in as Anna (with `owner`, as the machine's owner), with the plugins `plugins` and the
 * built-ins `leaveOut` left out too.
 */
export async function hooksWorld(
	options: {
		readonly plugins?: readonly string[];
		readonly leaveOut?: readonly string[];
		readonly viewport?: Viewport;
		readonly colorScheme?: "light" | "dark";
		readonly owner?: true;
	} = {},
): Promise<HooksWorld> {
	let pi = "";
	let team = "";
	let secret = "";
	const annaMade = Promise.withResolvers<PersonId>();
	const page = await openPage(
		{
			plugins: ["test/plugins/hooks-probe", TEST_PLACES, ...(options.plugins ?? [])],
			leaveOut: ["chrome", "home", "onboarding", ...(options.leaveOut ?? [])],
			viewport: options.viewport ?? DESKTOP,
			colorScheme: options.colorScheme,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await thingsStore(server.host, rctx);
					pi = store.pi;
					const make = (name: string) =>
						store.makeWorkspace(
							{
								kind: Place.name,
								workspace: ids.workspace(pi),
								name,
								input: {},
								by: BY,
							},
							ctx,
						);
					team = await make("Team");
					secret = await make("Secret");
					const id = await store.createPerson({ name: "Anna", madeBy: BY }, ctx);
					annaMade.resolve(id);
					await store.setRole(
						{
							workspace: ids.workspace(team),
							party: { kind: "person", person: id },
							role: "editor",
							source: BY,
							by: BY,
						},
						ctx,
					);
					return options.owner === true
						? owner(server, ctx)
						: ({ kind: "person", person: id, name: "Anna" } as const);
				}, ctx),
		},
		context,
	);
	await recordFrames(page);
	const anna = await annaMade.promise;
	const store: HooksWorld["store"] = (write) =>
		page.server.host.root(async (ctx) => write(await thingsStore(page.server.host, ctx), ctx), context);
	const role: HooksWorld["role"] = async (thing, role) => {
		await store((s, ctx) =>
			s.setRole(
				{
					workspace: ids.workspace(team),
					thing,
					party: { kind: "person", person: anna },
					role,
					source: BY,
					by: BY,
				},
				ctx,
			),
		);
	};
	const value = <T>(expression: string) => page.browser.evaluate<T>(expression);
	return {
		page,
		pi: ids.workspace(pi),
		team: ids.workspace(team),
		secret,
		anna,
		store,
		role,
		bell: async ({ workspace = team, role: rung = "viewer" } = {}) => {
			const thing = await store((s, ctx) =>
				s.make({ kind: BellKind.name, name: "Bell", workspace: ids.workspace(workspace), input: {}, by: BY }, ctx),
			);
			if (workspace === team) await role(thing, rung);
			return thing;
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
					(await (await ctx.get(SignIns, {})).rows.ofPersonByLastUse.page({ person: anna }, 10, ctx)).items[0]!
						.signIn,
				context,
			);
			(await page.server.host.registry(ServerRuntime, context)).value.closeLinks(signIn);
		},
		close: () => page.close(context),
	};
}

/**
 * What the page runs before its own scripts with `scheduleLongTimers` (or a page test's own
 * `Page.addScriptToEvaluateOnNewDocument`): `setTimeout` of 10 s and more keeps the timer in `window.longTimers`
 * (cleared by `clearTimeout`, run by `fireLongTimer(id)`), shorter ones run as ever.
 */
export const LONG_TIMERS = `window.longTimers = [];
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
