// The chrome's page tests' world (`plugins/chrome/test/*.test.ts`): the test app's tree and people (the things
// plugin's `test-app-page.ts`: the app A, its child C, a child it doesn't show O, a nested app N with a child M; Anna
// in A, Kim only in C, Lea only in O) on a page whose root is the chrome. The World serves its lists: `Locate` (where
// each workspace sits for the reader) and a person's roots (Anna's A, Kim's C, Lea's O). Also a page signed in as the
// machine's owner with the plugins a test names (`ownerPage`), and the frame helpers the chrome's tests share
// (`holdFrames`, `PAINTED`, `press`).

import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { type Browser, type OpenedPage, openPage, type Viewport } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../things/contract.server.ts";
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

/** A page signed in as `who`, its root the chrome; closed however `fn` ends. */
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
	return paging(who, fn, { ...options, chrome: true });
}

/**
 * A page of the chrome with `plugins`, signed in as the machine's owner: closed however `fn` ends, after checking the
 * page and the server reported nothing.
 */
export async function ownerPage(
	plugins: readonly string[],
	look: { readonly viewport: Viewport; readonly colorScheme?: "light" | "dark" },
	fn: (page: OpenedPage) => Promise<void>,
): Promise<void> {
	const page = await openPage(
		{
			plugins: [...plugins],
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
