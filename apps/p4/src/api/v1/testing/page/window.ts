// The page stand-ins' browser window: a jsdom window made the process's own (`window`, `document`, `navigator`,
// `location`, `localStorage`, the DOM's interfaces, `addEventListener` on the window, ...), as a page's code reads
// them, bare or through `window`. A page stand-in opens one of its own (`openWindow`), so nothing one case's page left
// (its history owner, its sheets, its storage, its listeners) reaches the next; the register (`dom.ts`) opens the first
// before anything loads React DOM, which decides at its load whether there is a DOM. What jsdom has no part of is given
// here: no layout (a no-op `ResizeObserver` and `IntersectionObserver`, which never call back, `scrollIntoView` and an
// element's `scrollTo`, which move nothing, and empty rects of a range), no animations (`getAnimations`), no target
// ranges of an input event (`getTargetRanges`), no hit testing to redirect a captured pointer (`setPointerCapture`
// keeps the record, nothing retargeted); a size the test gives elements (`ElementSize`: `clientHeight` and
// `clientWidth`, no layout); and the DOM's `addEventListener` takes Node's `AbortSignal`
// (`AbortController` and `AbortSignal` stay Node's), which jsdom alone refuses. The window's own `history`,
// `navigation` and `matchMedia` come from the caller (`page-stand-ins.ts`).

import { JSDOM } from "jsdom";
import { ORIGIN } from "./origin.ts";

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

/** The window's listening methods, inherited from `EventTarget` (so not among its own names), which Node lacks. */
const WINDOW_EVENTS: readonly string[] = ["addEventListener", "removeEventListener", "dispatchEvent"];

/**
 * A size a test gives the elements `selector` matches (a virtual list's scroller): their `clientHeight` and
 * `clientWidth` in pixels (0 left out). Nothing is laid out by it: their content, their scroll and every other box stay
 * as jsdom has them.
 */
export type ElementSize = { readonly selector: string; readonly height?: number; readonly width?: number };

/**
 * Opens a window at `address` (a path of `ORIGIN`) with `own` on it (`history`, `navigation`, `matchMedia`), and makes
 * it the process's: every name of the window that Node lacks, and those of `WINDOWS_OWN`, read from it from now on.
 */
export function openWindow(
	address: string,
	own: Readonly<Record<string, unknown>>,
	sizes: readonly ElementSize[] = [],
): JSDOM {
	const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", {
		url: new URL(address, ORIGIN).href,
		pretendToBeVisual: true,
	});
	const { window } = dom;
	window.Element.prototype.scrollIntoView = () => {};
	// An element's own scroll (the chrome's main area set back to its top on a move): nothing laid out to move.
	window.Element.prototype.scrollTo = () => {};
	// What an editor and its popups call that jsdom has no part of (no layout, no animations): Elanor's composer reads
	// the input's target ranges and a range's rects for its caret; Base UI waits for an element's animations to end.
	window.Element.prototype.getAnimations = () => [];
	window.InputEvent.prototype.getTargetRanges = () => [];
	window.Range.prototype.getBoundingClientRect = () => new window.DOMRect(0, 0, 0, 0);
	window.Range.prototype.getClientRects = noRects;
	capturePointers(window);
	// Sizes only, no layout: an element a test sized (`ElementSize`, the first whose selector it matches) answers its
	// `clientHeight` and `clientWidth`; every other element 0, as jsdom does.
	for (const [name, side] of [
		["clientHeight", "height"],
		["clientWidth", "width"],
	] as const) {
		Object.defineProperty(window.Element.prototype, name, {
			configurable: true,
			get(this: Element) {
				return sizes.find(({ selector }) => this.matches(selector))?.[side] ?? 0;
			},
		});
	}
	// The bridges of Node's signals end with the window (`window.close()`, a page stand-in's close or a start that
	// failed): a Node signal that outlives the page keeps nothing of it.
	const lifetime = new AbortController();
	acceptNodeSignals(window, lifetime.signal);
	const close = window.close.bind(window);
	window.close = () => {
		lifetime.abort();
		close();
	};
	const given: Record<string, unknown> = { ResizeObserver: NoLayout, IntersectionObserver: NoLayout, ...own };
	for (const [name, value] of Object.entries(given)) {
		Object.defineProperty(window, name, { value, configurable: true, writable: true });
	}
	// The window's names as the process's: a page's code reads them bare (`document`, `history.state`, `navigation`), and
	// calls the window's own listening methods bare too (`addEventListener("pagehide", leave)`), which it inherits.
	const named = window as unknown as Record<string, unknown>;
	for (const name of [...Object.getOwnPropertyNames(window), ...WINDOW_EVENTS]) {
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

/**
 * Lets the DOM take Node's `AbortSignal` in `addEventListener(…, { signal })`, as a browser's one realm does: jsdom
 * accepts only its own window's, and a page's code makes Node's (`AbortController` stays Node's: made from a window, a
 * signal kept by anything after the page closed would keep that window). Each Node signal gets one signal of the
 * window's, its bridge, which aborts with it: shared by every listener given that signal here, kept by the window
 * alone (a map the window's `addEventListener` holds, weak by Node's signal), and Node's signal holds the bridge only
 * through a listener that `lifetime` (the window's) removes when the window closes. A listener removed, run once or
 * given the signal again keeps the bridge until its signal aborts or the window closes, not longer. Not the DOM's own
 * order: a listener of Node's signal added before the bridge runs before the bridge aborts, so it may still reach a DOM
 * listener given that signal (a browser removes the DOM's listeners first); nothing a page does depends on that.
 */
function acceptNodeSignals(window: JSDOM["window"], lifetime: AbortSignal): void {
	const add = window.EventTarget.prototype.addEventListener;
	const bridges = new WeakMap<AbortSignal, AbortSignal>();
	// Two realms meet here: a signal of the window's goes through as it is (a boolean, not a type guard: both realms'
	// signals have the DOM's type).
	const ofWindow = (signal: AbortSignal): boolean => signal instanceof window.AbortSignal;
	const bridgeOf = (signal: AbortSignal): AbortSignal => {
		let bridge = bridges.get(signal);
		if (bridge === undefined) {
			const controller = new window.AbortController();
			if (signal.aborted) controller.abort();
			else signal.addEventListener("abort", () => controller.abort(), { once: true, signal: lifetime });
			bridge = controller.signal;
			bridges.set(signal, bridge);
		}
		return bridge;
	};
	window.EventTarget.prototype.addEventListener = function (
		this: EventTarget,
		type: string,
		listener: EventListenerOrEventListenerObject | null,
		options?: boolean | AddEventListenerOptions,
	): void {
		if (typeof options !== "object" || options.signal === undefined || ofWindow(options.signal)) {
			add.call(this, type, listener, options);
			return;
		}
		add.call(this, type, listener, { ...options, signal: bridgeOf(options.signal) });
	};
}

/**
 * Pointer capture as a browser keeps its record, with no hit testing to redirect: an element's `setPointerCapture(id)`
 * makes it the one element capturing pointer `id` (taking it from another), `releasePointerCapture(id)` ends its
 * capture, `hasPointerCapture(id)` answers whether it holds it, and a `pointerup` or `pointercancel` of that pointer
 * releases it once its dispatch is over, as a browser does after either: every listener it reaches, a window's among
 * them, still sees the capture, and one stopping its propagation doesn't keep it. Nothing is retargeted (events go where the test dispatches them: there is
 * no layout to leave), no `gotpointercapture` or `lostpointercapture` is fired, and an id is taken as given (a browser
 * refuses one of no active pointer).
 */
function capturePointers(window: JSDOM["window"]): void {
	const captured = new Map<number, Element>();
	const proto = window.Element.prototype;
	proto.setPointerCapture = function (this: Element, pointerId: number): void {
		captured.set(pointerId, this);
	};
	proto.releasePointerCapture = function (this: Element, pointerId: number): void {
		if (captured.get(pointerId) === this) captured.delete(pointerId);
	};
	proto.hasPointerCapture = function (this: Element, pointerId: number): boolean {
		return captured.get(pointerId) === this;
	};
	// After the pointer's up or cancel has gone to every listener it reaches, however its propagation went: the capture
	// ends, in the window's own dispatch, so nothing of a removed element outlives the event.
	const dispatch = window.EventTarget.prototype.dispatchEvent;
	window.EventTarget.prototype.dispatchEvent = function (this: EventTarget, event: Event): boolean {
		try {
			return dispatch.call(this, event);
		} finally {
			// Only a pointer event has these types (user-event's and a test's alike are the window's `PointerEvent`).
			if (event.type === "pointerup" || event.type === "pointercancel")
				captured.delete((event as PointerEvent).pointerId);
		}
	};
}

/** An empty list of rects, as a range with no layout has (`Range.getClientRects`). */
function noRects(): DOMRectList {
	const rects: DOMRect[] = [];
	return Object.assign(rects, { item: () => null }) as unknown as DOMRectList;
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
