// The page stand-ins' browser window: a jsdom window made the process's own (`window`, `document`, `navigator`,
// `location`, `localStorage`, the DOM's interfaces, ...), as a page's code reads them, bare or through `window`. A page
// stand-in opens one of its own (`openWindow`), so nothing one case's page left (its history owner, its sheets, its
// storage, its listeners) reaches the next; the register (`dom.ts`) opens the first before anything loads React DOM,
// which decides at its load whether there is a DOM. What jsdom has no part of is given here: no layout (a no-op
// `ResizeObserver` and `IntersectionObserver`, which never call back, and `scrollIntoView`, which moves nothing); the
// window's own `history`, `navigation` and `matchMedia` come from the caller (`page-stand-ins.ts`).

import { JSDOM } from "jsdom";

/** The origin of a page stand-in's addresses. */
export const ORIGIN = "http://pi.test";

/** Node's own globals before any window: a window's name among them stays Node's, but those of `WINDOWS_OWN`. */
const NODE_GLOBALS: ReadonlySet<string> = new Set(Object.getOwnPropertyNames(globalThis));

/**
 * The window's names Node has too, taken from the window: what a page's code dispatches on the DOM or stores in the
 * page must be the window's (jsdom refuses Node's `Event`; Node's `localStorage` is a file's).
 */
const WINDOWS_OWN: ReadonlySet<string> = new Set([
	"navigator",
	"localStorage",
	"sessionStorage",
	"Event",
	"CustomEvent",
]);

/**
 * Opens a window at `address` (a path of `ORIGIN`) with `own` on it (`history`, `navigation`, `matchMedia`), and makes
 * it the process's: every name of the window that Node lacks, and those of `WINDOWS_OWN`, read from it from now on.
 */
export function openWindow(address: string, own: Readonly<Record<string, unknown>>): JSDOM {
	const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", {
		url: new URL(address, ORIGIN).href,
		pretendToBeVisual: true,
	});
	const { window } = dom;
	window.Element.prototype.scrollIntoView = () => {};
	const given: Record<string, unknown> = { ResizeObserver: NoLayout, IntersectionObserver: NoLayout, ...own };
	for (const [name, value] of Object.entries(given)) {
		Object.defineProperty(window, name, { value, configurable: true, writable: true });
	}
	// The window's names as the process's: a page's code reads them bare (`document`, `history.state`, `navigation`).
	const named = window as unknown as Record<string, unknown>;
	for (const name of Object.getOwnPropertyNames(window)) {
		if (NODE_GLOBALS.has(name) && !WINDOWS_OWN.has(name)) continue;
		const value = named[name];
		// A function of the window called bare (`getComputedStyle(element)`, `requestAnimationFrame(step)`) is the
		// window's method; a class (an interface, upper case) is no method.
		const read =
			typeof value === "function" && /^[a-z]/.test(name)
				? () => (named[name] as (...args: unknown[]) => unknown).bind(window)
				: () => named[name];
		Object.defineProperty(globalThis, name, { get: read, configurable: true });
	}
	return dom;
}

/** An observer of layout, which jsdom has none of: it never calls back. */
class NoLayout {
	observe(): void {}
	unobserve(): void {}
	disconnect(): void {}
	takeRecords(): [] {
		return [];
	}
}
