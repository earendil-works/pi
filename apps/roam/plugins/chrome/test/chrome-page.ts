// The chrome's page tests' world (`plugins/chrome/test/*.test.ts`): the test app's tree and people (the things plugin's
// `test-app-page.ts`: A, opening with the test app, its children C and O, N below A, opening with the nested app, with
// a child M; Anna in A, Kim only in C, Lea only in O) on a page whose root is the chrome. The World serves its lists:
// `Locate` (where each workspace sits for the reader, its path from Pi) and a person's roots (Anna's A, Kim's C, Lea's
// O). Also a page signed in as the machine's owner with the plugins a test names (`ownerPage`), and the frame helpers
// the chrome's tests share (`holdFrames`, `press`).

import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	type Browser,
	type OpenedPage,
	openPage,
	owner,
	type StoreWrites,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { at, historyMoves, meOver, PAINTED, pathTo, piSettings, recordHistory } from "../../../test/page-tools.ts";
import { WITHOUT_APPS } from "../../../test/support.ts";
import { paging, personOf, type Tree, type Who } from "../../../test/test-app-page.ts";
export {
	at,
	historyMoves,
	meOver,
	PAINTED,
	pathTo,
	personOf,
	piSettings,
	recordHistory,
	type StoreWrites,
	type Tree,
	type Who,
};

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
			// The built-in apps left out: home's global apps are the tests' own, and no install default is offered.
			leaveOut: WITHOUT_APPS,
			as: owner,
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

/** The DevTools modifier for the page's `mod` shortcuts is Meta (4) on Apple devices and Ctrl (2) elsewhere. */
export async function modOf(browser: Browser): Promise<number> {
	const apple = await browser.evaluate<boolean>(`/^(Mac|iPhone|iPad|iPod)/.test(navigator.platform)`);
	return apple ? 4 : 2;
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

/** What the chrome says when signing out failed, and when the server refused to end the sign-in. */
export const SIGN_OUT_FAILED = "Signing out didn't work. Check the connection and try again.";
export const SIGN_OUT_REFUSED = "Another sign-in provider signed in this browser. Sign out through that provider.";

/** The chrome's failure line's text, `null` while there is none. */
export const ERROR_TEXT = `(document.querySelector("[data-error-line]")?.textContent ?? null)`;

/**
 * Stands in for the page's sign-out request (its own `fetch` for that one path): the server answering `status`, or
 * the request failing on its way (`"network"`); `sent` counts the requests, `restoreSignOut` sends them again.
 */
export function failSignOut(page: OpenedPage, how: number | "network"): Promise<void> {
	return page.browser.evaluate(`(() => {
		window.realFetch ??= window.fetch;
		window.sent = 0;
		window.fetch = (input, init) => {
			if (!String(input).endsWith("/_pi-roam/sign-out")) return window.realFetch(input, init);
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

/**
 * The platform's new-tab modifier as DevTools' input names it: Cmd (Meta, 4) on macOS, where Ctrl and the primary button
 * is a context menu and no click; Ctrl (2) elsewhere.
 */
const NEW_TAB_MODIFIER = process.platform === "darwin" ? 4 : 2;

/**
 * Clicks the first element `selector` matches at its centre with the browser's own input, as a person opening a link
 * elsewhere would: the platform's new-tab modifier and the primary button (`new-tab`), or the middle button (`middle`).
 */
export async function clickElsewhere(page: OpenedPage, selector: string, how: "new-tab" | "middle"): Promise<void> {
	const box = await page.browser.box(selector);
	const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	const button =
		how === "new-tab"
			? { modifiers: NEW_TAB_MODIFIER, button: "left", buttons: 1 }
			: { modifiers: 0, button: "middle", buttons: 4 };
	for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
		await page.browser.call("Input.dispatchMouseEvent", {
			type,
			...at,
			modifiers: button.modifiers,
			button: type === "mouseMoved" ? "none" : button.button,
			buttons: type === "mousePressed" ? button.buttons : 0,
			clickCount: 1,
		});
	}
}

/**
 * How many pages (tabs) the page's browser context has open: the process's Chromium holds other tests' contexts too.
 */
export async function openPages(page: OpenedPage): Promise<number> {
	const { targetInfos } = (await page.browser.call("Target.getTargets")) as {
		readonly targetInfos: readonly { readonly type: string; readonly browserContextId: string }[];
	};
	return targetInfos.filter(
		({ type, browserContextId }) => type === "page" && browserContextId === page.browser.context,
	).length;
}
