// The host bridge's wire format: what the host that shows the page (the macOS app, the Windows app, the Radius shell)
// gives the page, and what the page tells it. Only what the app skeletons and Radius need (ERNDL-1084, ERNDL-1085,
// ERNDL-1199): the values (safe areas, the link base) and the pointer in the titlebar area one way, and a route to
// show; the page's `hello`, `ready`, the control under the pointer, its route, its appearance and `bye` the other. The
// full bridge is ERNDL-1106. The macOS app implements these shapes as written here
// (`apps/p3-mac/PiKit/Sources/PiKit/HostBridge.swift`); the Windows app (`apps/p3-windows/Pi.Core/HostBridge.cs`)
// still speaks the earlier form of the pointer (`controls`) until its switch; the Radius shell speaks the subset below
// (`packages/control-plane/client/src/views/pi-shell/host-bridge.ts` in the Radius repository).
//
// - Transports (`transport.ts`): WebKit's message handler (the macOS app) or WebView2's channel (the Windows app), with
//   the app's messages as `HOST_EVENT` on `window`; or, framed by a parent of another origin and with no app global
//   (Radius: the Pi's CSP lets only the relay-verified shell frame it), `postMessage` with each message in the envelope
//   `{ channel: CHANNEL, message }`. Framed, the page posts `hello` to its parent for any origin (it carries only the
//   version) and everything after it only to the origin of the parent's first valid reply, whose messages alone it
//   takes from then on. The Radius subset: `show`, `safe-areas` and `navigate` one way; `hello`, `ready`, `route`,
//   `appearance` and `bye` the other; no pointer. In Radius there are no first values: the page renders at once and the
//   shell covers it until the `ready` that answers its first `show` (ERNDL-1199, decided 19). Each `show` transfers a
//   `MessagePort` of its own (one per handshake; beside the envelope, not a field in it): the document keeps the latest
//   as its departure port and says `bye` on it, and only there, when it is hidden (`pagehide`: a navigation, a reload,
//   the back-forward cache), since by then its window is gone and the shell could not tell whose `bye` it was. A bridge
//   that stops in a living document (an apply) says `bye` through the window, as in an app.
// - The link base (`linkBase`, Radius only; the apps send none): the absolute URL a route's key is appended to for a
//   link opened outside the page (a new tab), the shell's page of this Pi; without it, the page's own origin.
// - `route` and `appearance` (page to host, every transport, never answered): the page's route after `hello` and on
//   each change (`key`, the path and query, opaque to the host; `title`, the document's), and its light or dark
//   preference after `hello` and on each change (decided 18 of ERNDL-1199: the page decides, a host follows with its
//   own chrome). `navigate` (host to page): show the route `key`, a plain absolute path of the page's own, in a new
//   history entry (`entry: "push"`) or in place of the current one (`"replace"`): the page alone writes the history of
//   its frame, the host never does for a move within its Pi (ERNDL-1199, review rounds 3 and 4).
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
// Every message says the version of the bridge it speaks (`version`, beside the values it carries, not in them):
// `window.piHost` and the host's messages (`safe-areas`, `show`, `pointer`, `navigate`), the page's `hello`, `ready`,
// `pointer`, `route`, `appearance` and `bye`. Each side checks it first: a message in another version is ignored
// quietly (it is not malformed: the app and p3 are updated apart), only one in its own version that does not fit is
// reported. The app shows no page whose `ready` says another version, and covers one whose `hello` does. Lengths are
// CSS pixels of the layout viewport, which is the window's content area (page zoom 1).

import { arr, int, lit, nul, num, obj, opt, type Static, str, union } from "@earendil-works/p3/v1";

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

/** The envelope's channel on the framed transport (`postMessage`). */
export const CHANNEL = "pi-host";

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

/** A route's key: the path and query of a page of this Pi (as Radius's `isFramePath` takes it: at most 2,048). */
const Key = str({ min: 1, max: 2_048 });

/** The link base: an absolute URL of at most 2,048 characters (checked in full where it is used: `links.ts`). */
const LinkBase = opt(str({ min: 1, max: 2_048 }));

/** The values (the safe areas, the link base) and their number: what `window.piHost`, a change and a `show` carry. */
const Values = { sequence: Sequence, safeAreas: SafeAreas, linkBase: LinkBase };

/** What the app keeps in `window.piHost`: the bridge's version and the current values with their number. */
export const HostValues = obj({ version: lit(VERSION), ...Values });

/** What the app keeps in `window.piHost`. */
export type HostValues = Static<typeof HostValues>;

/**
 * The host's message to the page: the values changed (`safe-areas`); a document committed (or said `hello`) and the
 * host asks it for `ready` with the current values, sent again with a new number (`show`); the pointer moved in the
 * titlebar area, to `at`, or left it (`null`), the app's pointer numbered `ask` (`pointer`); or show the route `key`,
 * in a new history entry or in place of the current one (`navigate`).
 */
export const HostMessage = union([
	obj({ kind: union([lit("safe-areas"), lit("show")]), version: lit(VERSION), ...Values }),
	obj({ kind: lit("pointer"), version: lit(VERSION), ask: Sequence, at: union([Point, nul()]) }),
	obj({ kind: lit("navigate"), version: lit(VERSION), key: Key, entry: union([lit("push"), lit("replace")]) }),
]);

/** The host's message to the page. */
export type HostMessage = Static<typeof HostMessage>;

/** The page's light or dark preference: the system's scheme, or one forced. */
export const Appearance = union([lit("system"), lit("light"), lit("dark")]);

/** The page's light or dark preference. */
export type Appearance = Static<typeof Appearance>;

/**
 * The page's message to the host: the bridge started in this document, in its version (once, before anything else;
 * framed, again for a document restored from the back-forward cache); `ready`, its answer at its start (with first
 * values) and to `show`: the values with `sequence` are applied and a frame with them is on screen (the host shows the
 * page from then on); `pointer`, its answer to the app's pointer numbered `ask`: the control at its point (`control`, a
 * box in the viewport holding the point) or none, with the current values' number `sequence` (the app drags the window
 * only from a point the page answered with none); `route`, where the page is (`key`) and its title; `appearance`, its
 * light or dark preference; or `bye`: the bridge stopped (last), its answers stand no more, or the framed document is
 * hidden (on its departure port, see the header).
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
	obj({ kind: lit("route"), version: lit(VERSION), key: Key, title: str({ max: 256 }) }),
	obj({ kind: lit("appearance"), version: lit(VERSION), preference: Appearance }),
]);

/** The page's message to the host. */
export type PageMessage = Static<typeof PageMessage>;

/** A message on the framed transport: the envelope that keeps the bridge's messages apart from other `postMessage`s. */
export type Framed = { readonly channel: typeof CHANNEL; readonly message: HostMessage | PageMessage };

/**
 * Whether `key` is a route of the page's own a host may name: a plain absolute path with an optional query, at most
 * 2,048 characters, no `//` at its start, no backslash, control character or fragment, no `.` or `..` segment (also
 * encoded), so it never leaves the page's origin (Radius's `isFramePath`, the same rule both ways).
 */
export function isRouteKey(key: string): boolean {
	if (key.length > 2_048 || !key.startsWith("/") || key.startsWith("//")) return false;
	// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it refuses.
	if (/[\\#\u0000-\u001f\u007f]/u.test(key)) return false;
	const [path = ""] = key.split("?", 1);
	return path.split("/").every((segment) => {
		try {
			const decoded = decodeURIComponent(segment);
			return decoded !== "." && decoded !== ".." && !decoded.includes("\\");
		} catch {
			return false;
		}
	});
}
