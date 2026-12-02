// The chrome's page tests' world (`plugins/chrome/test/*.test.ts`): the test app's tree and people (the things
// plugin's `test-app-page.ts`: the app A, its child C, a child it doesn't show O, a nested app N with a child M; Anna
// in A, Kim only in C, Lea only in O) on a page whose root is the chrome, with the things fixtures behind the lists:
// a person's roots and where each workspace sits (`Locate`) as the people rules would answer them; a page signed in as
// the machine's owner with the plugins a test names (`ownerPage`); and the frame helpers the chrome's tests share
// (`holdFrames`, `PAINTED`, `press`).

import assert from "node:assert/strict";
import { type ChildRow, BACKGROUND_CONTEXT as context, type LocateAnswer } from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { type Browser, type OpenedPage, openPage, type PagePerson, type Viewport } from "@earendil-works/p4/v1/testing";
import { Fixtures } from "../../../test/plugins/things-fixtures/contract.ts";
import { ThingsStore } from "../../things/contract.server.ts";
// in A, Kim only in C, Lea only in O) on a page whose root is the chrome. The World serves `Locate` (where each
// workspace sits for the reader); the things fixtures serve a person's roots, the one list the World doesn't serve yet.
import { type ChildRow, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { OpenedPage, Viewport } from "@earendil-works/p4/v1/testing";
import type { StoreWrites } from "../../things/test/page-world.ts";
import {
	at,
	historyMoves,
	paging,
	personOf,
	recordHistory,
	type Tree,
	type Who,
} from "../../things/test/test-app-page.ts";

export { at, historyMoves, personOf, recordHistory, type StoreWrites, type Tree, type Who };

/** A page signed in as `who`, its root the chrome, the fixtures serving its roots (below); closed however `fn` ends. */
export function chromePage(
	who: Who,
	fn: (page: OpenedPage, tree: Tree, writes: StoreWrites) => Promise<void>,
	options: {
		readonly viewport?: Viewport;
		readonly plugins?: readonly string[];
		readonly name?: string;
		readonly colorScheme?: "light" | "dark";
	} = {},
): Promise<void> {
	return paging(
		who,
		async (page, tree, writes) => {
			await roots(page, tree, who, [rootOf(tree, who)]);
			await fn(page, tree, writes);
		},
		{ ...options, chrome: true, fixtures: true },
	);
}

/**
 * A page of the chrome with `plugins` and the things fixtures, signed in as the machine's owner, whose roots the
 * fixtures answer (none): closed however `fn` ends, after checking the page and the server reported nothing.
 */
export async function ownerPage(
	plugins: readonly string[],
	look: { readonly viewport: Viewport; readonly colorScheme?: "light" | "dark" },
	fn: (page: OpenedPage) => Promise<void>,
): Promise<void> {
	const page = await openPage(
		{
			plugins: [...plugins, "test/plugins/things-fixtures"],
			as: async (server, ctx) => {
				const owner = await server.host.root(async (r) => (await r.get(ThingsStore, {})).machineOwner({}, r), ctx);
				return { kind: "person", id: owner.person, name: owner.name };
			},
			viewport: look.viewport,
			colorScheme: look.colorScheme,
		},
		context,
	);
	try {
		await roots(page, page.as, []);
		await fn(page);
		assert.deepEqual(page.browser.errors, []);
		assert.deepEqual(page.server.errors, []);
	} finally {
		await page.close(context);
	}
}

/**
 * Presses `selector` in the owner's phone bar: a click event on the element itself, since the owner's Plugins chip
 * comes with its hold and moves the bar's buttons, so a click at a measured point can land on its neighbour.
 */
export function press(page: OpenedPage, selector: string): Promise<void> {
	return page.browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
}

/**
 * Holds the page's animation frames while `when` (a script) holds: a frame asked then waits until `resumeFrames()`;
 * the browser's own frames (layout, media queries) still run.
 */
export async function holdFrames(browser: Browser, when = "true"): Promise<void> {
	await browser.evaluate(`(() => {
		window.framesWaiting = [];
		window.nativeFrame = requestAnimationFrame.bind(window);
		window.requestAnimationFrame = (frame) => ((${when}) ? window.framesWaiting.push(frame) : window.nativeFrame(frame));
		// New frames run again, the held ones still wait.
		window.passFrames = () => {
			window.requestAnimationFrame = window.nativeFrame;
		};
		window.resumeFrames = () => {
			window.requestAnimationFrame = window.nativeFrame;
			for (const frame of window.framesWaiting.splice(0)) window.nativeFrame(frame);
		};
	})()`);
}

/** Resolves once the page has painted its next frame. */
export const PAINTED = "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))";

/** What the chrome says when signing out failed, and when the server refused to end the sign-in. */
export const SIGN_OUT_FAILED = "Signing out didn't work. Check the connection and try again.";
export const SIGN_OUT_REFUSED = "This sign-in can't be ended here: another sign-in provider made it.";

/** The chrome's failure line's text, `null` while there is none. */
export const ERROR_TEXT = `(document.querySelector("[data-chrome-error]")?.textContent ?? null)`;

/**
 * Stands in for the page's sign-out request (its own `fetch` for that one path): the server answering `status`, or
 * the request failing on its way (`"network"`); `sent` counts the requests, `restoreSignOut` sends them again.
 */
export function failSignOut(page: OpenedPage, how: number | "network"): Promise<void> {
	return page.browser.evaluate(`(() => {
		window.realFetch ??= window.fetch;
		window.sent = 0;
		window.fetch = (input, init) => {
			if (!String(input).endsWith("/_p4/sign-out")) return window.realFetch(input, init);
			window.sent += 1;
			return ${how === "network" ? `Promise.reject(new TypeError("network lost"))` : `Promise.resolve(new Response(null, { status: ${how} }))`};
		};
	})()`);
}

/** The page's own `fetch` again, after `failSignOut`. */
export function restoreSignOut(page: OpenedPage): Promise<void> {
	return page.browser.evaluate(`window.fetch = window.realFetch`);
}

/** The accessible names of the page's status elements, as Chromium's accessibility tree has them. */
export async function statusNames(page: OpenedPage): Promise<readonly (string | undefined)[]> {
	const tree = (await page.browser.call("Accessibility.getFullAXTree")) as {
		readonly nodes: readonly {
			readonly role?: { readonly value: string };
			readonly name?: { readonly value: string };
		}[];
	};
	return tree.nodes.filter((node) => node.role?.value === "status").map((node) => node.name?.value);
}

/** A child row of `workspace` named `name` of kind `kind`. */
export function child(workspace: string, name: string, kind = "things.plain"): ChildRow {
	return { workspace, kind, name, sort: name.toLowerCase(), archived: { kind: "no" } };
}

/** Where a workspace sits for a reader: its chain (the reader's highest present workspace first) and its own row. */
export function sits(path: readonly ChildRow[]): LocateAnswer {
	return { kind: "ready", placement: "workspace", path: [...path], row: path.at(-1)! };
}

/**
 * What the fixtures answer `who` on the tree: Anna's root is the app A, Kim's the child C, Lea's the other O; each
 * workspace's chain from there.
 */
async function answer(page: OpenedPage, who: Who, tree: Tree): Promise<void> {
	const A = child(tree.A, "App", "test-app.app");
	const C = child(tree.C, "Child", "test-app.child");
	const O = child(tree.O, "Other", "test-app.other");
	const N = child(tree.N, "Nested", "test-app.nested");
	const M = child(tree.M, "Inner", "test-app.child");
	const chains: Record<Who, readonly (readonly ChildRow[])[]> = {
		anna: [[A], [A, C], [A, O], [A, N], [A, N, M]],
		kim: [[C]],
		lea: [[O]],
	};
	const chain = chains[who];
	for (const path of chain) await locate(page, path.at(-1)!.workspace, {}, sits(path), who);
	await roots(page, { kind: "person", id: who, name: who }, [chain[0]!.at(0)!]);
}

/** Sets `person`'s topmost workspaces (the roots list, not archived). */
export function roots(page: OpenedPage, person: PagePerson, rows: readonly ChildRow[]): Promise<void> {
	const caller = callerKey(person);
	return page.server.host.root(async (ctx) => {
		const fixtures = await ctx.get(Fixtures, {});
		await fixtures.rows({ list: "things.roots-list", params: { archived: false }, caller, rows: [...rows] }, ctx);
		await fixtures.admit({ list: "things.roots-list", params: { archived: false }, caller, admitted: true }, ctx);
/** `who`'s topmost workspace in the tree: Anna's the app A, Kim's the child C, Lea's the other O. */
function rootOf(tree: Tree, who: Who): ChildRow {
	switch (who) {
		case "anna":
			return child(tree.A, "App", "test-app.app");
		case "kim":
			return child(tree.C, "Child", "test-app.child");
		case "lea":
			return child(tree.O, "Other", "test-app.other");
	}
/** Sets `who`'s topmost workspaces (the roots list, not archived). */
export function roots(page: OpenedPage, tree: Tree, who: Who, rows: readonly ChildRow[]): Promise<void> {
	const caller = `person:${tree.person[who]}`;
		const params = { archived: false };
		await fixtures.rows({ list: "things.roots-list", params, caller, rows: [...rows] }, ctx);
		await fixtures.admit({ list: "things.roots-list", params, caller, admitted: true }, ctx);
	}, context);
}
