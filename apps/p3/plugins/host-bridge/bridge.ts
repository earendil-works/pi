// The host bridge's wire format: what the app that shows the page (the macOS app, the Windows app) gives the page, and
// what the page tells it. Only what the app skeletons need (ERNDL-1084, ERNDL-1085): the safe areas and the pointer in
// the titlebar area one way; the page's `hello`, `ready`, the control under the pointer and `bye` the other. The full
// bridge is ERNDL-1106; the apps implement these shapes as written here (the macOS app:
// `apps/p3-mac/PiKit/Sources/PiKit/HostBridge.swift`; the Windows app: `apps/p3-windows/Pi.Core/HostBridge.cs`).
//
// - The app numbers the values it sends (`sequence`, growing with each, and never starting again for one web view, also
//   not at a sign-in: a number of the document before must never count for the next). The page's `ready` and `pointer`
//   say which values they reflect, so the app tells which document and which values a message belongs to by its number,
//   never by when it came: the app learns of a commit on another channel than the page's messages, in no order with
//   them. The page ignores values not newer than the ones it applied.
// - First values: the app defines `window.piHost = { version, sequence: 0, safeAreas }` before any page script runs
//   (one line of data; where the web view promises no order between it and the first message, as WebView2, only if no
//   message set it already), so the page applies them before its first render. They are numbered 0, a number that never
//   counts: a document starting gets them maybe before the app learned of its commit, while the document before still
//   counts.
// - Messages: the app sets `window.piHost` to the values and their number (only when newer than the ones there: each
//   send is a task of its own, one may run late), then dispatches `HOST_EVENT` on `window` with a `HostMessage` as its
//   `detail`: `safe-areas` for a change, `show` after a document committed (a load, a reload, a page restored from the
//   back-forward cache): the current values again, with a new number n, which only that document can receive. The app
//   shows that document once it said `ready` with n or a later number, and takes its answers about the pointer only
//   with such a number.
// - `ready` is the page's answer: the values with that number are applied and a frame with them is on screen (the
//   answer follows its state, as a Chord call's result follows the state it committed), so the app may uncover the page
//   (no flash; it never uncovers after a timer). The page answers once when its bridge starts, with the values in
//   `window.piHost` (a `show` sent before the bridge listened is answered so), and each `show`, the latest only, also
//   one whose values it has already; never a change. Each answer waits until the page's first frame with content and
//   the frame with the latest values are on screen (`page-bridge.ts`, ERNDL-1202).
// - The pointer (owner, 2026-12-01): the app drags the window from the titlebar area only where the page marked it for
//   dragging and has no control (`controls.ts`; owner, review round 8: the page marks, as with CSS `app-region`), so it
//   needs to know, at a mouse-down there, whether the point under the pointer is such a point. It tells the page where
//   the pointer is in the area as it moves there (`pointer`, the point as the app has it, not rounded; at most one a
//   frame, the latest, is enough; `null` once it left the area or is over the window's own controls; `window.piHost`
//   untouched), each with a number of its own (`ask`, growing with each pointer it gives, `null` too, never starting
//   again for a web view). It gives the current pointer again, `null` included, to each new document and each new
//   bridge in one (a `hello` in its version: an apply of this plugin), which start with none. The page answers, once
//   values in its version came (also before its first `ready`), with the control at that point (`pointer`, with the
//   `ask` it answers and the current values' number), at once and again each animation frame while the pointer stays,
//   when the answer changed: whatever changes the page under a resting pointer (a `:hover`, the focus, a stylesheet, an
//   animation) is answered within a frame. The app takes a point as free only from an answer to the pointer it gave
//   last, so a click goes to the window's drag only where the page said none, a frame and the answer's way ago at most:
//   a control painted in that time can lose a press to a drag (`controls.ts`). A bridge that stops (an apply of this
//   plugin replaced or removed it) says `bye`, in its version: the app gives the current pointer again, as to a new
//   bridge, so the stopped bridge's answers count no more and none comes until another bridge answers (Astra, review
//   round 6: else the last free answer of a removed bridge stood for good).
// - Only the Pi's page: the app defines `window.piHost` in top-level documents only (frames inside the page get none)
//   and keeps the top-level document on the Pi's origin (a link to another site opens outside the app); it takes
//   messages only from the top-level document on the Pi's origin.
// - The page's messages (`PageMessage`) go to the app's handler `window.webkit.messageHandlers[HANDLER]` (WebKit, the
//   macOS app) or to WebView2's `window.chrome.webview.postMessage` (the Windows app).
//
// The app replaces a value, never changes one in place, and the page keeps the values it applied as they came. Objects
// are closed: within a version neither side adds a field; a new message, field or meaning is a new version (`VERSION`).
// Until p3's first release the format changes in place, at version 1: no app or page of an earlier form is supported.
// Every message says the version of the bridge it speaks (`version`, in the envelope, not in the values it carries):
// `window.piHost` and the app's messages, the page's `hello`, `ready`, `pointer` and `bye`. Each side checks it first:
// a message in another version is ignored quietly (it is not malformed: the app and p3 are updated apart), only one in
// its own version that does not fit is reported. The app shows no page whose `ready` says another version, and covers
// one whose `hello` does. Lengths are CSS pixels of the layout viewport, which is the window's content area (page zoom
// 1).

import { arr, int, lit, nul, num, obj, type Static, str, union } from "@earendil-works/p3/v1";

/** The bridge's version, which every message says (the header says when it changes). */
export const VERSION = 1;

/**
 * Whether `value`, whatever the other side sent, says this bridge's version (a trust boundary: a message in another
 * version is ignored quietly, before its shape is checked).
 */
export function inThisVersion(value: unknown): boolean {
	// Feature detection at the trust boundary: the version is the one field every version's messages keep.
	return typeof value === "object" && value !== null && "version" in value && value.version === VERSION;
}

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

/** A point in the viewport. */
export const Point = obj({ x: Length, y: Length });

/** A point in the viewport. */
export type Point = Static<typeof Point>;

/** Whether `a` and `b` are the same rectangle. */
export function sameRect(a: Rect, b: Rect): boolean {
	return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

/**
 * Where the app's own controls cover the page, modelled on Apple's safe areas (the spike's contract): `insets`, the
 * distance from each edge that full-width content and UI keep out of; `titlebarArea` (Window Controls Overlay), the
 * free span of the top bar beside the app's controls, where the page may draw its own and the app drags the window from
 * what it leaves empty; `regions`, each native control's rectangle by id (`window-controls`): where, never what.
 */
export const SafeAreas = obj({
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

/** What the app keeps in `window.piHost`: the bridge's version, the current values and their number. */
export const HostValues = obj({ version: lit(VERSION), sequence: Sequence, safeAreas: SafeAreas });

/** What the app keeps in `window.piHost`. */
export type HostValues = Static<typeof HostValues>;

/**
 * The app's message to the page: the safe areas changed (`safe-areas`); a document committed and the app asks it for
 * `ready` with the current values, sent again with a new number (`show`); or the pointer moved in the titlebar area, to
 * `at`, or left it (`null`), the app's pointer numbered `ask` (`pointer`).
 */
export const HostMessage = union([
	obj({ kind: lit("safe-areas"), version: lit(VERSION), sequence: Sequence, safeAreas: SafeAreas }),
	obj({ kind: lit("show"), version: lit(VERSION), sequence: Sequence, safeAreas: SafeAreas }),
	obj({ kind: lit("pointer"), version: lit(VERSION), ask: Sequence, at: union([Point, nul()]) }),
]);

/** The app's message to the page. */
export type HostMessage = Static<typeof HostMessage>;

/**
 * The page's message to the app: the bridge started in this document, in its version (once, before anything else);
 * `ready`, its answer at its start and to `show`: the values with `sequence` are applied and a frame with them is on
 * screen (the app shows the page from then on); `pointer`, its answer to the app's pointer numbered `ask`: the control
 * at its point (`control`, a box in the viewport holding the point) or none, with the current values' number `sequence`
 * (the app drags the window only from a point the page answered with none); or `bye`: the bridge stopped (last), its
 * answers stand no more.
 */
export const PageMessage = union([
	obj({ kind: lit("hello"), version: lit(VERSION) }),
	obj({ kind: lit("bye"), version: lit(VERSION) }),
	obj({ kind: lit("ready"), version: lit(VERSION), sequence: Sequence }),
	obj({
		kind: lit("pointer"),
		version: lit(VERSION),
		sequence: Sequence,
		ask: Sequence,
		control: union([Rect, nul()]),
	}),
]);

/** The page's message to the app. */
export type PageMessage = Static<typeof PageMessage>;
