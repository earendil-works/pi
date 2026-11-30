// The host bridge's wire format: what the app that shows the page (the macOS app, the Windows app) gives the page, and
// what the page tells it. Only what the app skeletons need (ERNDL-1084, ERNDL-1085): the safe areas one way; the page's
// `hello`, its controls in the top bar and `ready` the other. The full bridge is ERNDL-1106; the apps implement these
// shapes as written here (the macOS app: `apps/p3-mac/PiKit/Sources/PiKit/HostBridge.swift`; the Windows app:
// `apps/p3-windows/Pi.Core/HostBridge.cs`).
//
// - The app numbers the values it sends (`sequence`, growing with each, and never starting again for one web view, also
//   not at a sign-in: a number of the document before must never count for the next). The page's `ready` and
//   `controls` say which values they reflect, so the app tells which document and which values a message belongs to by
//   its number, never by when it came: the app learns of a commit on another channel than the page's messages, in no
//   order with them. The page ignores values not newer than the ones it applied.
// - First values: the app defines `window.piHost = { safeAreas, sequence: 0 }` before any page script runs (one line
//   of data), so the page applies them before its first render. They are numbered 0, a number that never counts: a
//   document starting gets them maybe before the app learned of its commit, while the document before still counts.
// - Changes: the app sets `window.piHost` to the new values and their number, then dispatches `HOST_EVENT` on `window`
//   with a `HostMessage` as its `detail`. The page's bridge reads `window.piHost` when it starts (p3 starts it with its
//   plugins, after the document's first scripts), so values sent before it listens are not missed: it answers `ready`
//   with their number.
// - After a document committed (a load, a reload, a page restored from the back-forward cache), the app sends it the
//   current values again, as a change with a new number, and shows that document only once it said `ready` with that
//   number or a later one: only the new document can have it.
// - `ready`: the values with that number are applied and a frame with them is on screen, so the app may uncover the
//   page (no flash; it never uncovers after a timer). The page says it once its first frame with content is on screen,
//   and again after each newer values message, once their frame is (`page-bridge.ts`, ERNDL-1202).
// - Only the Pi's page: the app defines `window.piHost` in the top-level document on the Pi's origin only (frames inside
//   the page get none) and takes messages only from there.
// - The page's messages (`PageMessage`) go to the app's handler `window.webkit.messageHandlers[HANDLER]` (WebKit, the
//   macOS app) or to WebView2's `window.chrome.webview.postMessage` (the Windows app).
//
// The app replaces a value, never changes one in place, and the page keeps the values it applied as they came. Objects
// are closed: within a version neither side adds a field; a new message, field or meaning is a new version (`VERSION`).
// Until p3's first release the format changes in place, at version 1: no app or page of an earlier form is supported.
// Each side says the version it speaks: the app in `safeAreas.version`, the page in `hello` and `ready`; the page
// ignores safe areas of a version it does not know, and the app shows no page whose `ready` says another, and covers
// one whose `hello` does. Lengths are CSS pixels of the layout viewport, which is the window's content area (page zoom
// 1).

import { arr, int, lit, num, obj, type Static, str, union } from "@earendil-works/p3/v1";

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

/** The number of the values the app sent: it grows with each message, first values included. */
const Sequence = int({ min: 0, max: Number.MAX_SAFE_INTEGER });

/** What the app keeps in `window.piHost`: the current values and their number. */
export const HostValues = obj({ safeAreas: SafeAreas, sequence: Sequence });

/** What the app keeps in `window.piHost`. */
export type HostValues = Static<typeof HostValues>;

/** The app's message to the page: the safe areas changed, or are sent again after a commit. */
export const HostMessage = obj({ kind: lit("safe-areas"), sequence: Sequence, safeAreas: SafeAreas });

/** The app's message to the page. */
export type HostMessage = Static<typeof HostMessage>;

/** The most controls one message names; a page with more reports its whole titlebar area as one. */
export const MAX_CONTROLS = 200;

/**
 * The page's message to the app: the bridge started in this document, in its version (once, before anything else);
 * `ready`: the values with `sequence` are applied and a frame with them is on screen (the app shows the page from
 * then on); or the rectangles of its controls in the titlebar area, sampled with the values with `sequence` (the app
 * drags the window from the rest of it).
 */
export const PageMessage = union([
	obj({ kind: lit("hello"), version: lit(VERSION) }),
	obj({ kind: lit("ready"), version: lit(VERSION), sequence: Sequence }),
	obj({ kind: lit("controls"), sequence: Sequence, controls: arr(Rect, { max: MAX_CONTROLS }) }),
]);

/** The page's message to the app. */
export type PageMessage = Static<typeof PageMessage>;
