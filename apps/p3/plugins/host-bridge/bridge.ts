// The host bridge's wire format: what the app that shows the page (the macOS app, the Windows app) gives the page, and
// what the page tells it. Only what the app skeletons need (ERNDL-1084, ERNDL-1085): the safe areas one way; the page's
// `hello`, its controls in the top bar and `ready` the other. The full bridge is ERNDL-1106; the apps implement these
// shapes as written here (the macOS app: `apps/p3-mac/PiKit/Sources/PiKit/HostBridge.swift`; the Windows app:
// `apps/p3-windows/Pi.Core/HostBridge.cs`).
//
// - First values: the app defines `window.piHost = { safeAreas }` before any page script runs (one line of data), so
//   the page applies them before its first render.
// - Changes: the app sets `window.piHost.safeAreas` to the new value, then dispatches `HOST_EVENT` on `window` with a
//   `HostMessage` as its `detail`. Page code that starts later (after an apply of this plugin, a reload) reads the
//   current value from `window.piHost`.
// - Every new document gets the current values: a load or a reload through the first values (the app keeps what it
//   injects current with every change), and one restored from the back-forward cache through a change, sent again when
//   it commits, after its `pageshow`; such a page says `hello` and reports its controls and `ready` only once that
//   came.
// - `ready`: the page's first frame with content is on screen, and the app may uncover it (no flash; it never uncovers
//   after a timer). The page decides it from events only (`page-bridge.ts`, ERNDL-1202).
// - Only the Pi's page: the app defines `window.piHost` in the top-level document on the Pi's origin only (frames inside
//   the page get none) and takes messages only from there.
// - The page's messages (`PageMessage`) go to the app's handler `window.webkit.messageHandlers[HANDLER]` (WebKit, the
//   macOS app) or to WebView2's `window.chrome.webview.postMessage` (the Windows app).
//
// The app replaces a value, never changes one in place, and the page keeps the values it applied as they came. Objects
// are closed: within a version neither side adds a field; a new message, field or meaning is a new version (`VERSION`).
// Each side says the version it speaks: the app in `safeAreas.version`, the page in `hello`; the page ignores safe
// areas of a version it does not know, and the app shows no page whose `hello` says another. Lengths are CSS pixels of
// the layout viewport, which is the window's content area (page zoom 1).

import { arr, lit, num, obj, type Static, str, union } from "@earendil-works/p3/v1";

/** The bridge's version, which both sides say (the header says when it changes). */
export const VERSION = 1;

/** The event the app dispatches on `window` with a change. */
export const HOST_EVENT = "pi-host";

/** The name of the app's WebKit message handler (the macOS app; WebView2's channel has no name). */
export const HANDLER = "piHost";

/** Any length or position: bounded, so a value no window has (and `Infinity`) is malformed. */
const Length = num({ min: 0, max: 100_000 });

/** A rectangle in the viewport. */
export const Rect = obj({ x: Length, y: Length, width: Length, height: Length });

/** A rectangle in the viewport. */
export type Rect = Static<typeof Rect>;

/** Whether `a` and `b` are the same rectangle. */
export function sameRect(a: Rect, b: Rect): boolean {
	return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

/**
 * Where the app's own controls cover the page, modelled on Apple's safe areas (the spike's contract, v1): `insets`, the
 * distance from each edge that full-width content and UI keep out of; `titlebarArea` (Window Controls Overlay), the
 * free span of the top bar beside the app's controls, where the page may draw its own and the app drags the window from
 * what it leaves empty; `regions`, each native control's rectangle by id (`window-controls`): where, never what.
 */
export const SafeAreas = obj({
	version: lit(VERSION),
	insets: obj({ top: Length, right: Length, bottom: Length, left: Length }),
	titlebarArea: Rect,
	regions: arr(obj({ id: str({ min: 1, max: 64 }), x: Length, y: Length, width: Length, height: Length }), {
		max: 16,
	}),
});

/** Where the app's own controls cover the page. */
export type SafeAreas = Static<typeof SafeAreas>;

/** The app's message to the page: the safe areas changed. */
export const HostMessage = obj({ kind: lit("safe-areas"), safeAreas: SafeAreas });

/** The app's message to the page. */
export type HostMessage = Static<typeof HostMessage>;

/** The most controls one message names; a page with more reports its whole titlebar area as one. */
export const MAX_CONTROLS = 200;

/**
 * The page's message to the app: the bridge started in this document, in its version (first, before anything else,
 * and again right before `ready`);
 * `ready`, its first frame with content is on screen (the app shows the page from then on; again after a reload of the
 * page or of this plugin); or the rectangles of its controls in the titlebar area (the app drags the window from the
 * rest of it).
 */
export const PageMessage = union([
	obj({ kind: lit("hello"), version: lit(VERSION) }),
	obj({ kind: lit("ready") }),
	obj({ kind: lit("controls"), controls: arr(Rect, { max: MAX_CONTROLS }) }),
]);

/** The page's message to the app. */
export type PageMessage = Static<typeof PageMessage>;
