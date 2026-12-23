// The conformance cases every host runs (`README.md`), written once here and given to the hosts as
// `fixture/conformance.json`: how a side takes each message, which route keys are the page's own, and traces of the
// host's and the apps' window's rules (`reference-host.ts`, `reference-window.ts`).

import type { HostEvent, HostSend } from "./reference-host.ts";
import type { WindowEffect, WindowEvent, WindowView } from "./reference-window.ts";

/** How a side takes a message: as `Reading`'s kinds (`schemas.ts`). */
export type Expect = "take" | "ignore" | "report" | "foreign";

/** A message one side sends and how the other takes it. */
export type MessageCase = { readonly name: string; readonly message: unknown; readonly expect: Expect };

/**
 * One step of a trace: an event, then whether the page is covered, whether the host takes it as signed out
 * (`signedOut`, capability `signIn`), and what the host sent for it.
 */
export type TraceStep = {
	readonly event: HostEvent;
	readonly covered: boolean;
	readonly signedOut: boolean;
	readonly sends: readonly HostSend[];
};

/**
 * A trace of the host's core rules from a host's start (covered, its numbers at 0, its values measured): `any` host,
 * or the `app`s only (a commit is theirs).
 */
export type Trace = { readonly name: string; readonly hosts: "any" | "app"; readonly steps: readonly TraceStep[] };

/** One step of a window trace: an event, then the window's state and the effects it asked for, in order. */
export type WindowTraceStep = {
	readonly event: WindowEvent;
	readonly view: WindowView;
	readonly effects: readonly WindowEffect[];
};

/**
 * A trace of an app's window (`reference-window.ts`) from its opening: `connecting`, its `ask` under way, `route` a
 * restored window's. `apps`: both, the Windows app only (WebView2's browser process), or the macOS app only (its
 * window task started again, `runStarted`).
 */
export type WindowTrace = {
	readonly name: string;
	readonly apps: "both" | "windows" | "mac";
	readonly route?: string;
	readonly steps: readonly WindowTraceStep[];
};

/** Values as an app with a 52 px bar and its window buttons at the leading edge gives them. */
const VALUES = {
	insets: { top: 52, right: 0, bottom: 0, left: 0 },
	titlebarArea: { x: 80, y: 0, width: 920, height: 52 },
	regions: [{ id: "window-controls", x: 19, y: 19, width: 52, height: 14 }],
};

/** The first number past the bridge's: 2^53. */
const PAST = 2 ** 53;

/** How the page takes what a host sends. */
export const HOST_MESSAGES: readonly MessageCase[] = [
	{
		name: "hello, the apps' capability",
		message: { kind: "hello", version: 1, sequence: 1, values: VALUES, capabilities: ["pointer"] },
		expect: "take",
	},
	{
		name: "hello naming a capability the page does not know",
		message: { kind: "hello", version: 1, sequence: 1, values: VALUES, capabilities: ["route", "future"] },
		expect: "take",
	},
	{
		name: "hello with a link base and no capability",
		message: {
			kind: "hello",
			version: 1,
			sequence: 3,
			values: { ...VALUES, linkBase: "https://radius.example/pi/acme/p1" },
			capabilities: [],
		},
		expect: "take",
	},
	{ name: "values", message: { kind: "values", version: 1, sequence: 2, values: VALUES }, expect: "take" },
	{
		name: "values numbered 2^53 - 1",
		message: { kind: "values", version: 1, sequence: PAST - 1, values: VALUES },
		expect: "take",
	},
	{
		name: "pointer at a point",
		message: { kind: "pointer", version: 1, ask: 1, at: { x: 10, y: 20 } },
		expect: "take",
	},
	{ name: "pointer gone", message: { kind: "pointer", version: 1, ask: 2, at: null }, expect: "take" },
	{
		name: "navigate, a new entry",
		message: { kind: "navigate", version: 1, key: "/s/1?tab=a", entry: "push" },
		expect: "take",
	},
	{
		name: "navigate, the current entry",
		message: { kind: "navigate", version: 1, key: "/", entry: "replace" },
		expect: "take",
	},
	{
		name: "the earlier form's show",
		message: { kind: "show", version: 1, sequence: 1, safeAreas: VALUES },
		expect: "ignore",
	},
	{
		name: "the earlier form's safe-areas",
		message: { kind: "safe-areas", version: 1, sequence: 1, safeAreas: VALUES },
		expect: "ignore",
	},
	{ name: "a kind the page does not know", message: { kind: "future", version: 1 }, expect: "ignore" },
	{
		name: "hello in another version",
		message: { kind: "hello", version: 2, sequence: 1, values: VALUES, capabilities: [] },
		expect: "ignore",
	},
	{ name: "no version", message: { kind: "values", sequence: 1, values: VALUES }, expect: "ignore" },
	{
		name: "a version as text",
		message: { kind: "values", version: "1", sequence: 1, values: VALUES },
		expect: "ignore",
	},
	{ name: "not an object", message: "hello", expect: "ignore" },
	{ name: "null", message: null, expect: "ignore" },
	{
		name: "hello without capabilities",
		message: { kind: "hello", version: 1, sequence: 1, values: VALUES },
		expect: "report",
	},
	{
		name: "hello with a field more",
		message: { kind: "hello", version: 1, sequence: 1, values: VALUES, capabilities: [], extra: true },
		expect: "report",
	},
	{
		name: "values with a negative length",
		message: {
			kind: "values",
			version: 1,
			sequence: 2,
			values: { ...VALUES, insets: { ...VALUES.insets, top: -1 } },
		},
		expect: "report",
	},
	{
		name: "values with a length past 100,000",
		message: {
			kind: "values",
			version: 1,
			sequence: 2,
			values: { ...VALUES, titlebarArea: { ...VALUES.titlebarArea, width: 100_001 } },
		},
		expect: "report",
	},
	{
		name: "values with 17 regions",
		message: {
			kind: "values",
			version: 1,
			sequence: 2,
			values: { ...VALUES, regions: Array.from({ length: 17 }, (_, i) => ({ ...VALUES.regions[0]!, id: `r${i}` })) },
		},
		expect: "report",
	},
	{
		name: "values with an empty link base",
		message: { kind: "values", version: 1, sequence: 2, values: { ...VALUES, linkBase: "" } },
		expect: "report",
	},
	{
		name: "values numbered 2^53",
		message: { kind: "values", version: 1, sequence: PAST, values: VALUES },
		expect: "report",
	},
	{
		name: "hello numbered 0",
		message: { kind: "hello", version: 1, sequence: 0, values: VALUES, capabilities: [] },
		expect: "report",
	},
	{
		name: "values numbered 0",
		message: { kind: "values", version: 1, sequence: 0, values: VALUES },
		expect: "report",
	},
	{ name: "pointer asked 0", message: { kind: "pointer", version: 1, ask: 0, at: null }, expect: "report" },
	{
		name: "values numbered 1.5",
		message: { kind: "values", version: 1, sequence: 1.5, values: VALUES },
		expect: "report",
	},
	{
		name: "navigate with another entry",
		message: { kind: "navigate", version: 1, key: "/", entry: "back" },
		expect: "report",
	},
	{ name: "pointer without a number", message: { kind: "pointer", version: 1, at: null }, expect: "report" },
	{ name: "download", message: { kind: "download", version: 1, ask: 1, file: "1.1" }, expect: "take" },
	{ name: "download without a file", message: { kind: "download", version: 1, ask: 1 }, expect: "report" },
	{ name: "over the page", message: { kind: "over", version: 1, at: { x: 120, y: 300.5 } }, expect: "take" },
	{ name: "over: it left", message: { kind: "over", version: 1, at: null }, expect: "take" },
	{ name: "over without a point", message: { kind: "over", version: 1 }, expect: "report" },
	{ name: "drop", message: { kind: "drop", version: 1, at: { x: 120, y: 300 } }, expect: "take" },
	{ name: "drop nowhere", message: { kind: "drop", version: 1, at: null }, expect: "report" },
	{
		name: "download of an empty file id",
		message: { kind: "download", version: 1, ask: 1, file: "" },
		expect: "report",
	},
];

/** How a host takes what the page sends. */
export const PAGE_MESSAGES: readonly MessageCase[] = [
	{ name: "hello", message: { kind: "hello", version: 1, appearance: "system" }, expect: "take" },
	{ name: "hello, dark", message: { kind: "hello", version: 1, appearance: "dark" }, expect: "take" },
	{ name: "ready", message: { kind: "ready", version: 1, sequence: 3 }, expect: "take" },
	{ name: "ready numbered 2^53 - 1", message: { kind: "ready", version: 1, sequence: PAST - 1 }, expect: "take" },
	{ name: "appearance", message: { kind: "appearance", version: 1, preference: "light" }, expect: "take" },
	{ name: "bye", message: { kind: "bye", version: 1 }, expect: "take" },
	{
		name: "pointer, no control",
		message: { kind: "pointer", version: 1, sequence: 1, ask: 4, control: null },
		expect: "take",
	},
	{
		name: "pointer, a control",
		message: { kind: "pointer", version: 1, sequence: 1, ask: 4, control: { x: 80, y: 4, width: 32.5, height: 32 } },
		expect: "take",
	},
	{
		name: "route, a new entry",
		message: { kind: "route", version: 1, key: "/s/1?tab=a", title: "A session", entry: "push" },
		expect: "take",
	},
	{
		name: "route, no new entry",
		message: { kind: "route", version: 1, key: "/", title: "", entry: "replace" },
		expect: "take",
	},
	{ name: "route without its entry", message: { kind: "route", version: 1, key: "/", title: "" }, expect: "report" },
	{ name: "signed out", message: { kind: "signedOut", version: 1, sequence: 3 }, expect: "take" },
	{
		name: "signed out with a field more",
		message: { kind: "signedOut", version: 1, sequence: 3, why: "x" },
		expect: "report",
	},
	{ name: "signed out in another version", message: { kind: "signedOut", version: 2, sequence: 3 }, expect: "ignore" },
	{ name: "signed out without a number", message: { kind: "signedOut", version: 1 }, expect: "report" },
	{ name: "signed out numbered 0", message: { kind: "signedOut", version: 1, sequence: 0 }, expect: "report" },
	{ name: "signed out numbered 2^53", message: { kind: "signedOut", version: 1, sequence: PAST }, expect: "report" },
	{ name: "hello in another version", message: { kind: "hello", version: 2 }, expect: "foreign" },
	{
		name: "hello in another version, whatever it holds",
		message: { kind: "hello", version: 7, appearance: "sepia", more: [1] },
		expect: "foreign",
	},
	{ name: "ready in another version", message: { kind: "ready", version: 2, sequence: 1 }, expect: "ignore" },
	{
		name: "the earlier form's controls",
		message: { kind: "controls", version: 1, sequence: 1, controls: [] },
		expect: "ignore",
	},
	{ name: "a kind the host does not know", message: { kind: "future", version: 1 }, expect: "ignore" },
	{ name: "no version", message: { kind: "bye" }, expect: "ignore" },
	{ name: "hello without its appearance", message: { kind: "hello", version: 1 }, expect: "report" },
	{
		name: "hello with another appearance",
		message: { kind: "hello", version: 1, appearance: "blue" },
		expect: "report",
	},
	{ name: "ready numbered 0", message: { kind: "ready", version: 1, sequence: 0 }, expect: "report" },
	{ name: "ready numbered 2^53", message: { kind: "ready", version: 1, sequence: PAST }, expect: "report" },
	{ name: "ready without a number", message: { kind: "ready", version: 1 }, expect: "report" },
	{ name: "bye with a field more", message: { kind: "bye", version: 1, reason: "x" }, expect: "report" },
	{
		name: "route with a title of 257 characters",
		message: { kind: "route", version: 1, key: "/", title: "t".repeat(257), entry: "replace" },
		expect: "report",
	},
	// Lengths are code points, as JSON Schema counts them, a lone surrogate one.
	{
		name: "route with a title of 256 supplementary characters",
		message: { kind: "route", version: 1, key: "/", title: "\u{1F600}".repeat(256), entry: "replace" },
		expect: "take",
	},
	{
		name: "route with a title of 257 supplementary characters",
		message: { kind: "route", version: 1, key: "/", title: "\u{1F600}".repeat(257), entry: "replace" },
		expect: "report",
	},
	{
		name: "route with a title of 256 lone surrogates",
		message: { kind: "route", version: 1, key: "/", title: "\ud800".repeat(256), entry: "replace" },
		expect: "take",
	},
	{
		name: "route with an empty key",
		message: { kind: "route", version: 1, key: "", title: "", entry: "push" },
		expect: "report",
	},
	{
		name: "pointer with a control of a negative length",
		message: { kind: "pointer", version: 1, sequence: 1, ask: 4, control: { x: 0, y: 0, width: -1, height: 1 } },
		expect: "report",
	},
	{
		name: "drag of two files",
		message: {
			kind: "drag",
			version: 1,
			files: [
				{ file: "1.1", name: "notes.md" },
				{ file: "1.2", name: "会議\u3000メモ.md" },
			],
		},
		expect: "take",
	},
	{
		name: "drag of a name of 255 supplementary characters",
		message: { kind: "drag", version: 1, files: [{ file: "1.1", name: "\u{1F600}".repeat(255) }] },
		expect: "take",
	},
	{ name: "drag of no file", message: { kind: "drag", version: 1, files: [] }, expect: "report" },
	{
		name: "drag of 101 files",
		message: {
			kind: "drag",
			version: 1,
			files: Array.from({ length: 101 }, (_, at) => ({ file: `1.${at + 1}`, name: `f${at}` })),
		},
		expect: "report",
	},
	{
		name: "drag of a name with a slash",
		message: { kind: "drag", version: 1, files: [{ file: "1.1", name: "../evil" }] },
		expect: "report",
	},
	{
		name: "drag of the name ..",
		message: { kind: "drag", version: 1, files: [{ file: "1.1", name: ".." }] },
		expect: "report",
	},
	{
		name: "drag of the name .",
		message: { kind: "drag", version: 1, files: [{ file: "1.1", name: "." }] },
		expect: "report",
	},
	{
		name: "drag of a name with a NUL",
		message: { kind: "drag", version: 1, files: [{ file: "1.1", name: "a\u0000b" }] },
		expect: "report",
	},
	{
		name: "drag of a name of 256 characters",
		message: { kind: "drag", version: 1, files: [{ file: "1.1", name: "n".repeat(256) }] },
		expect: "report",
	},
	{
		name: "drag of a file id of 65 characters",
		message: { kind: "drag", version: 1, files: [{ file: "f".repeat(65), name: "a" }] },
		expect: "report",
	},
	{
		name: "drag of a file with a field more",
		message: { kind: "drag", version: 1, files: [{ file: "1.1", name: "a", size: 3 }] },
		expect: "report",
	},
	{
		name: "download, an address",
		message: { kind: "download", version: 1, ask: 2, url: "http://127.0.0.1:4000/x/pi.files/download/w/m/a?s=1" },
		expect: "take",
	},
	{ name: "download, none", message: { kind: "download", version: 1, ask: 2, url: null }, expect: "take" },
	{
		name: "download of an empty address",
		message: { kind: "download", version: 1, ask: 2, url: "" },
		expect: "report",
	},
	{ name: "download without a number", message: { kind: "download", version: 1, url: null }, expect: "report" },
];

/**
 * How the page takes what a phone app sends (`native.ts`), apart from `HOST_MESSAGES`: a host that names none of these
 * capabilities never sends them.
 */
export const NATIVE_HOST_CASES: readonly MessageCase[] = [
	{ name: "key", message: { kind: "key", version: 1, id: "esc" }, expect: "take" },
	{ name: "key without an id", message: { kind: "key", version: 1 }, expect: "report" },
	{ name: "key of an empty id", message: { kind: "key", version: 1, id: "" }, expect: "report" },
	{
		name: "compose, a text",
		message: { kind: "compose", version: 1, id: "share-1", text: "Look at this" },
		expect: "take",
	},
	{
		name: "compose, a file",
		message: {
			kind: "compose",
			version: 1,
			id: "share-2",
			files: [{ name: "note.txt", type: "text/plain", data: "aGk=" }],
		},
		expect: "take",
	},
	{
		name: "compose, an empty file of no known type",
		message: { kind: "compose", version: 1, id: "share-2", files: [{ name: "empty", type: "", data: "" }] },
		expect: "take",
	},
	{ name: "compose of nothing", message: { kind: "compose", version: 1, id: "share-3" }, expect: "report" },
	{
		name: "compose of no files",
		message: { kind: "compose", version: 1, id: "share-3", files: [] },
		expect: "report",
	},
	{ name: "discard", message: { kind: "discard", version: 1, id: "share-1" }, expect: "take" },
	{ name: "discard without an id", message: { kind: "discard", version: 1 }, expect: "report" },
	{
		name: "discard of an id over 64 characters",
		message: { kind: "discard", version: 1, id: "a".repeat(65) },
		expect: "report",
	},
	{ name: "compose without an id", message: { kind: "compose", version: 1, text: "a" }, expect: "report" },
	{
		name: "compose of an id over 64 characters",
		message: { kind: "compose", version: 1, id: "a".repeat(65), text: "a" },
		expect: "report",
	},
	{
		name: "compose of a file with a path for a name",
		message: { kind: "compose", version: 1, id: "share-4", files: [{ name: "../a", type: "", data: "" }] },
		expect: "report",
	},
	{
		name: "compose of a file that isn't base64",
		message: { kind: "compose", version: 1, id: "share-4", files: [{ name: "a", type: "", data: "a b" }] },
		expect: "report",
	},
];

/** How a phone app takes what the page asks of its device (`native.ts`), apart from `PAGE_MESSAGES` for the same reason. */
export const NATIVE_PAGE_CASES: readonly MessageCase[] = [
	...["selection", "light", "medium", "heavy", "success", "warning", "error"].map(
		(style): MessageCase => ({
			name: `haptic, ${style}`,
			message: { kind: "haptic", version: 1, style },
			expect: "take",
		}),
	),
	{ name: "haptic of another style", message: { kind: "haptic", version: 1, style: "soft" }, expect: "report" },
	{
		name: "share, an address",
		message: { kind: "share", version: 1, title: "Fix the login", url: "https://pi.example/at/w/1" },
		expect: "take",
	},
	{ name: "share, a text", message: { kind: "share", version: 1, text: "Done" }, expect: "take" },
	{ name: "share of a title alone", message: { kind: "share", version: 1, title: "a" }, expect: "report" },
	{
		name: "share of a file's address",
		message: { kind: "share", version: 1, url: "file:///etc/hosts" },
		expect: "report",
	},
	{ name: "keys, no row", message: { kind: "keys", version: 1, items: null }, expect: "take" },
	{
		name: "keys",
		message: {
			kind: "keys",
			version: 1,
			items: [
				{ id: "ctrl", label: "Ctrl", pressed: true },
				{ id: "left", label: "Left", symbol: "arrow.left", repeats: true },
			],
		},
		expect: "take",
	},
	{ name: "keys, an empty row", message: { kind: "keys", version: 1, items: [] }, expect: "report" },
	{
		name: "17 keys",
		message: {
			kind: "keys",
			version: 1,
			items: Array.from({ length: 17 }, (_, at) => ({ id: `k${at}`, label: "k" })),
		},
		expect: "report",
	},
	{
		name: "keys of one id twice",
		message: {
			kind: "keys",
			version: 1,
			items: [
				{ id: "a", label: "a" },
				{ id: "a", label: "b" },
			],
		},
		expect: "report",
	},
	{ name: "composed", message: { kind: "composed", version: 1, id: "share-1" }, expect: "take" },
	{ name: "composed without an id", message: { kind: "composed", version: 1 }, expect: "report" },
];

/**
 * Route keys and whether they are the page's own (`isRouteKey`): the rule both sides check `route` and `navigate`
 * with; the shape's checks (a key of 1 to 2,048 characters) come first.
 */
export const ROUTE_KEYS: readonly { readonly key: string; readonly own: boolean }[] = [
	{ key: "/", own: true },
	{ key: "/s/123/c/2", own: true },
	{ key: "/a?scope=open&scope=assigned", own: true },
	{ key: "/a?next=../b", own: true },
	{ key: "/%E2%9C%93", own: true },
	{ key: `/${"x".repeat(2_047)}`, own: true },
	{ key: `/${"x".repeat(2_048)}`, own: false },
	{ key: "a/b", own: false },
	{ key: "//evil.example/a", own: false },
	{ key: "/a\\b", own: false },
	{ key: "/a%5Cb", own: false },
	{ key: "/a#top", own: false },
	{ key: "/a\u0001", own: false },
	{ key: "/a\u007f", own: false },
	{ key: "/a/../b", own: false },
	{ key: "/a/./b", own: false },
	{ key: "/a/%2e%2e/b", own: false },
	{ key: "/a/%2E/b", own: false },
	{ key: "/%zz", own: false },
];

/** A page message in this version. */
const page = (message: object): HostEvent => ({ kind: "page", message: { version: 1, ...message } });

/** A step that leaves the page covered or shown, not signed out, sending `sends`. */
const step = (event: HostEvent, covered: boolean, ...sends: HostSend[]): TraceStep => ({
	event,
	covered,
	signedOut: false,
	sends,
});

/** A step after which the host takes the page as signed out (so covered), sending `sends`. */
const out = (event: HostEvent, ...sends: HostSend[]): TraceStep => ({ event, covered: true, signedOut: true, sends });

const HELLO = page({ kind: "hello", appearance: "system" });
const ready = (sequence: number) => page({ kind: "ready", sequence });
const signedOut = (sequence: number) => page({ kind: "signedOut", sequence });
const hello = (sequence: number): HostSend => ({ kind: "hello", sequence });
const COMMIT: HostEvent = { kind: "commit" };
const CHANGED: HostEvent = { kind: "values-changed" };

/** The host's handshake rules, as traces from a host's start. */
export const TRACES: readonly Trace[] = [
	{
		name: "a page's hello is answered with the host's, and its ready uncovers",
		hosts: "any",
		steps: [step(HELLO, true, hello(1)), step(ready(1), false)],
	},
	{
		name: "a ready older than the latest hello counts for nothing",
		hosts: "any",
		steps: [step(HELLO, true, hello(1)), step(HELLO, true, hello(2)), step(ready(1), true), step(ready(2), false)],
	},
	{
		name: "a ready for newer values counts",
		hosts: "any",
		steps: [step(HELLO, true, hello(1)), step(CHANGED, true, { kind: "values", sequence: 2 }), step(ready(2), false)],
	},
	{
		name: "a change of the values is sent, numbered, and asks nothing",
		hosts: "any",
		steps: [
			step(HELLO, true, hello(1)),
			step(ready(1), false),
			step(CHANGED, false, { kind: "values", sequence: 2 }),
		],
	},
	{
		name: "a hello covers a shown page again until its ready",
		hosts: "any",
		steps: [step(HELLO, true, hello(1)), step(ready(1), false), step(HELLO, true, hello(2)), step(ready(2), false)],
	},
	{
		name: "a bye covers until a ready answers a later hello",
		hosts: "any",
		steps: [
			step(HELLO, true, hello(1)),
			step(ready(1), false),
			step(page({ kind: "bye" }), true),
			step(ready(1), true),
			step(HELLO, true, hello(2)),
			step(ready(2), false),
		],
	},
	{
		name: "a bye while a hello waits drops the ask: the leaving document's ready counts for nothing",
		hosts: "any",
		steps: [
			step(HELLO, true, hello(1)),
			step(page({ kind: "bye" }), true),
			step(ready(1), true),
			step(HELLO, true, hello(2)),
			step(ready(2), false),
		],
	},
	{
		name: "a hello in another version stays covered and asks nothing",
		hosts: "any",
		steps: [step({ kind: "page", message: { kind: "hello", version: 2 } }, true), step(ready(1), true)],
	},
	{
		name: "unknown kinds and malformed messages change nothing",
		hosts: "any",
		steps: [
			step(HELLO, true, hello(1)),
			step(page({ kind: "controls", sequence: 1, controls: [] }), true),
			step(page({ kind: "ready", sequence: -1 }), true),
			step(page({ kind: "ready", version: 2, sequence: 1 }), true),
			step(ready(1), false),
		],
	},
	{
		name: "a commit covers and asks the new document; the document before's late ready counts for nothing",
		hosts: "app",
		steps: [
			step(HELLO, true, hello(1)),
			step(ready(1), false),
			step(COMMIT, true, hello(2)),
			step(ready(1), true),
			step(ready(2), false),
		],
	},
	{
		name: "a new document's hello before its commit: the commit asks once more",
		hosts: "app",
		steps: [
			step(HELLO, true, hello(1)),
			step(ready(1), false),
			step(HELLO, true, hello(2)),
			step(ready(2), false),
			step(COMMIT, true, hello(3)),
			step(ready(3), false),
		],
	},
	{
		name: "a commit before the page's hello: both are asked, the latest ready uncovers",
		hosts: "app",
		steps: [step(COMMIT, true, hello(1)), step(HELLO, true, hello(2)), step(ready(1), true), step(ready(2), false)],
	},
	{
		name: "a page with no sign-in: its signedOut counts, and its ready keeps the cover",
		hosts: "any",
		steps: [step(HELLO, true, hello(1)), out(signedOut(1)), out(ready(1))],
	},
	{
		name: "a signedOut older than the latest hello counts for nothing, before or after that hello's ready",
		hosts: "any",
		steps: [
			step(HELLO, true, hello(1)),
			step(HELLO, true, hello(2)),
			step(signedOut(1), true),
			step(ready(2), false),
			step(signedOut(1), false),
			out(signedOut(2)),
		],
	},
	{
		name: "a signedOut after its hello's ready still counts: the page is covered again",
		hosts: "any",
		steps: [step(HELLO, true, hello(1)), step(ready(1), false), out(signedOut(1))],
	},
	{
		name: "a signedOut counts by its hello's number, whatever values came since",
		hosts: "any",
		steps: [
			step(HELLO, true, hello(1)),
			step(CHANGED, true, { kind: "values", sequence: 2 }),
			step(ready(2), false),
			out(signedOut(1)),
		],
	},
	{
		name: "a signedOut numbered above the latest hello counts",
		hosts: "any",
		steps: [step(HELLO, true, hello(1)), out(signedOut(2))],
	},
	{
		name: "a bye drops the ask: the leaving document's late signedOut counts for nothing",
		hosts: "any",
		steps: [
			step(HELLO, true, hello(1)),
			step(page({ kind: "bye" }), true),
			step(signedOut(1), true),
			step(HELLO, true, hello(2)),
			step(ready(2), false),
		],
	},
	{
		name: "a page in another version drops the ask: a late signedOut of the page before counts for nothing",
		hosts: "any",
		steps: [
			step(HELLO, true, hello(1)),
			step({ kind: "page", message: { kind: "hello", version: 2 } }, true),
			step(signedOut(1), true),
		],
	},
	{
		name: "a commit's hello numbers the new document: its signedOut counts, and the page's next hello is not answered",
		hosts: "app",
		steps: [step(signedOut(1), true), step(COMMIT, true, hello(1)), out(signedOut(1)), out(HELLO)],
	},
	{
		name: "a commit asks the new document; the document before's late signedOut counts for nothing",
		hosts: "app",
		steps: [
			step(HELLO, true, hello(1)),
			step(COMMIT, true, hello(2)),
			step(signedOut(1), true),
			step(ready(1), true),
			step(ready(2), false),
		],
	},
];

/** A window step: `event`, then the window in `view`, having asked for `effects`. */
const at = (event: WindowEvent, view: WindowView, ...effects: WindowEffect[]): WindowTraceStep => ({
	event,
	view,
	effects,
});

/** The window in `state`, with `recovered` as given. */
const state = (name: WindowView["state"], recovered = false): WindowView => ({ state: name, recovered });

const ask: WindowEffect = { kind: "ask" };
const wait: WindowEffect = { kind: "wait" };
const giveAgain: WindowEffect = { kind: "giveAgain" };
const sayHello: WindowEffect = { kind: "hello" };
const load = (route: string): WindowEffect => ({ kind: "load", route });
const COMMITTED: WindowEvent = { kind: "committed", document: true, settled: true };
const COMMIT_EFFECTS: readonly WindowEffect[] = [sayHello];

/** From `connecting` to the kept sign-in found valid and the route loaded (`recovered` throughout as given). */
function signIn(route: string, recovered = false): WindowTraceStep[] {
	return [
		at({ kind: "connected" }, state("opening", recovered), { kind: "open" }),
		at(COMMITTED, state("opening", recovered)),
		at({ kind: "navigationEnded", settled: true }, state("checking", recovered), { kind: "check" }),
		at({ kind: "checked", result: "valid", measured: true }, state("loading", recovered), load(route)),
	];
}

/** The loaded route's document commits and says `ready`: shown, the recovery given back. */
function show(recovered = false): WindowTraceStep[] {
	return [at(COMMITTED, state("loading", recovered), ...COMMIT_EFFECTS), at({ kind: "ready" }, state("shown"))];
}

/** The window's recovery and sign-in rows. */
export const WINDOW_TRACES: readonly WindowTrace[] = [
	{
		name: "after the sign-in, a restored window loads its route",
		apps: "both",
		route: "/w/pi/notes?view=list",
		steps: [...signIn("/w/pi/notes?view=list"), ...show()],
	},
	{
		name: "a window with no route loads the root",
		apps: "both",
		steps: [...signIn("/"), ...show()],
	},
	{
		name: "a route under /_pi-roam/ is never loaded after a sign-in: the root instead",
		apps: "both",
		route: "/_pi-roam/sign-in/owner/x",
		steps: [...signIn("/"), ...show()],
	},
	{
		// The base's old prefix, where every base route is served too.
		name: "a route under /_p4/ is never loaded after a sign-in: the root instead",
		apps: "both",
		route: "/_p4/sign-in/owner/x",
		steps: [...signIn("/"), ...show()],
	},
	{
		name: "a window not yet measured loads its route once measured",
		apps: "both",
		route: "/w/pi",
		steps: [
			...signIn("/w/pi").slice(0, 3),
			at({ kind: "checked", result: "valid", measured: false }, state("measuring")),
			at({ kind: "measured" }, state("loading"), load("/w/pi")),
			...show(),
		],
	},
	{
		name: "a page crash reloads in place, never a sign-in; a page shown gives the recovery back",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "crashed" }, state("loading", true), giveAgain, { kind: "reload" }),
			...show(true),
			at({ kind: "crashed" }, state("loading", true), giveAgain, { kind: "reload" }),
		],
	},
	{
		name: "a second crash before a page is shown: the fallback; Reload signs in with the kept sign-in and loads the route",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "crashed" }, state("loading", true), giveAgain, { kind: "reload" }),
			at({ kind: "crashed" }, { state: "fallback", recovered: true, reason: "crashed" }, giveAgain),
			at({ kind: "slow" }, { state: "fallback", recovered: true, reason: "crashed" }),
			at({ kind: "signInStarted", route: "/w/pi/s/1?tab=2" }, state("connecting"), giveAgain, ask),
			...signIn("/w/pi/s/1?tab=2"),
			...show(),
		],
	},
	{
		name: "the Pi lost: waiting for its socket spends nothing, then the kept sign-in and the route",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "lost", route: "/w/pi/s/1" }, state("waitingForPi", true), giveAgain, wait),
			at({ kind: "waited" }, state("connecting", true), ask),
			at({ kind: "noPi" }, state("waitingForPi", true), wait),
			at({ kind: "waited" }, state("connecting", true), ask),
			at({ kind: "noPi" }, state("waitingForPi", true), wait),
			at({ kind: "waited" }, state("connecting", true), ask),
			...signIn("/w/pi/s/1", true),
			...show(true),
		],
	},
	{
		name: "the Pi still unreachable after the wait: the fallback, with no Show anyway",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "lost", route: "/w/pi" }, state("waitingForPi", true), giveAgain, wait),
			at({ kind: "waited" }, state("connecting", true), ask),
			at({ kind: "connected" }, state("opening", true), { kind: "open" }),
			at({ kind: "navigationEnded", settled: true }, { state: "fallback", recovered: true, reason: "unreachable" }),
			at({ kind: "showAnyway" }, { state: "fallback", recovered: true, reason: "unreachable" }),
		],
	},
	{
		name: "the kept sign-in refused: a fresh owner link, once more if refused; refused again, the fallback",
		apps: "both",
		steps: [
			...signIn("/").slice(0, 3),
			at({ kind: "checked", result: "refused", measured: true }, state("redeeming"), { kind: "redeem" }),
			at({ kind: "redeemed", result: "refused", measured: true }, state("redeeming"), { kind: "redeem" }),
			at(
				{ kind: "redeemed", result: "refused", measured: true },
				{
					state: "fallback",
					recovered: false,
					reason: "signInRefused",
				},
			),
			at({ kind: "signInStarted" }, state("connecting"), giveAgain, ask),
		],
	},
	{
		name: "no sign-in kept: an owner link redeemed, then the route",
		apps: "both",
		route: "/w/pi",
		steps: [
			...signIn("/w/pi").slice(0, 3),
			at({ kind: "checked", result: "none", measured: true }, state("redeeming"), { kind: "redeem" }),
			at({ kind: "redeemed", result: "kept", measured: true }, state("loading"), load("/w/pi")),
			...show(),
		],
	},
	{
		name: "a failed script on a covered page: one fresh hello; its failure too, the fallback; Show anyway shows the page",
		apps: "both",
		steps: [
			...signIn("/"),
			at(COMMITTED, state("loading"), ...COMMIT_EFFECTS),
			at({ kind: "scriptFailed" }, state("loading"), sayHello),
			at({ kind: "scriptFailed" }, { state: "fallback", recovered: false, reason: "notReady" }),
			at({ kind: "showAnyway" }, state("shown")),
			// The notReady fallback cleared the retry: the next failure asks a fresh hello.
			at({ kind: "scriptFailed" }, state("shown"), sayHello),
		],
	},
	{
		name: "Show anyway from the fallback keeps the page's navigation and its owed hello",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "crashed" }, state("loading", true), giveAgain, { kind: "reload" }),
			at(COMMITTED, state("loading", true), ...COMMIT_EFFECTS),
			at({ kind: "navigationStarted" }, state("loading", true)),
			at({ kind: "scriptFailed" }, state("loading", true)),
			at({ kind: "lost" }, { state: "fallback", recovered: true, reason: "unreachable" }, giveAgain),
			at({ kind: "showAnyway" }, state("shown")),
			at({ kind: "navigationEnded", settled: true }, state("shown"), sayHello),
		],
	},
	{
		name: "a commit under the fallback settles the navigation and clears the retry, as any commit",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "crashed" }, state("loading", true), giveAgain, { kind: "reload" }),
			at(COMMITTED, state("loading", true), ...COMMIT_EFFECTS),
			at({ kind: "navigationStarted" }, state("loading", true)),
			at({ kind: "scriptFailed" }, state("loading", true)),
			at({ kind: "lost" }, { state: "fallback", recovered: true, reason: "unreachable" }, giveAgain),
			at(COMMITTED, { state: "fallback", recovered: true, reason: "unreachable" }),
			at({ kind: "showAnyway" }, state("shown")),
			at({ kind: "navigationEnded", settled: true }, state("shown")),
		],
	},
	{
		name: "a navigation that ends under the fallback is over when Show anyway shows the page",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "crashed" }, state("loading", true), giveAgain, { kind: "reload" }),
			at(COMMITTED, state("loading", true), ...COMMIT_EFFECTS),
			at({ kind: "navigationStarted" }, state("loading", true)),
			at({ kind: "lost" }, { state: "fallback", recovered: true, reason: "unreachable" }, giveAgain),
			at({ kind: "navigationEnded", settled: true }, { state: "fallback", recovered: true, reason: "unreachable" }),
			at({ kind: "showAnyway" }, state("shown")),
			at({ kind: "scriptFailed" }, state("shown"), sayHello),
		],
	},
	{
		name: "a navigation that starts under the fallback is under way when Show anyway shows the page",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "crashed" }, state("loading", true), giveAgain, { kind: "reload" }),
			at(COMMITTED, state("loading", true), ...COMMIT_EFFECTS),
			at({ kind: "lost" }, { state: "fallback", recovered: true, reason: "unreachable" }, giveAgain),
			at({ kind: "navigationStarted" }, { state: "fallback", recovered: true, reason: "unreachable" }),
			at({ kind: "showAnyway" }, state("shown")),
			at({ kind: "scriptFailed" }, state("shown")),
			at({ kind: "navigationEnded", settled: true }, state("shown"), sayHello),
		],
	},
	{
		name: "a hello asked under the fallback and delivered leaves nothing asked: Show anyway's page gets its fresh hello",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "crashed" }, state("loading", true), giveAgain, { kind: "reload" }),
			at(COMMITTED, state("loading", true), ...COMMIT_EFFECTS),
			at({ kind: "navigationStarted" }, state("loading", true)),
			at({ kind: "scriptFailed" }, state("loading", true)),
			at({ kind: "lost" }, { state: "fallback", recovered: true, reason: "unreachable" }, giveAgain),
			at(
				{ kind: "navigationEnded", settled: true },
				{ state: "fallback", recovered: true, reason: "unreachable" },
				sayHello,
			),
			at({ kind: "delivered" }, { state: "fallback", recovered: true, reason: "unreachable" }),
			at({ kind: "showAnyway" }, state("shown")),
			at({ kind: "scriptFailed" }, state("shown"), sayHello),
		],
	},
	{
		name: "a hello asked under the fallback that fails clears the retry: Show anyway's page gets its fresh hello",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "crashed" }, state("loading", true), giveAgain, { kind: "reload" }),
			at(COMMITTED, state("loading", true), ...COMMIT_EFFECTS),
			at({ kind: "navigationStarted" }, state("loading", true)),
			at({ kind: "scriptFailed" }, state("loading", true)),
			at({ kind: "lost" }, { state: "fallback", recovered: true, reason: "unreachable" }, giveAgain),
			at(
				{ kind: "navigationEnded", settled: true },
				{ state: "fallback", recovered: true, reason: "unreachable" },
				sayHello,
			),
			at({ kind: "scriptFailed" }, { state: "fallback", recovered: true, reason: "unreachable" }),
			at({ kind: "showAnyway" }, state("shown")),
			at({ kind: "scriptFailed" }, state("shown"), sayHello),
		],
	},
	{
		name: "an unsettled end under the fallback leaves a navigation under way, as on a page",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "crashed" }, state("loading", true), giveAgain, { kind: "reload" }),
			at(COMMITTED, state("loading", true), ...COMMIT_EFFECTS),
			at({ kind: "lost" }, { state: "fallback", recovered: true, reason: "unreachable" }, giveAgain),
			at({ kind: "navigationEnded", settled: false }, { state: "fallback", recovered: true, reason: "unreachable" }),
			at({ kind: "showAnyway" }, state("shown")),
			at({ kind: "scriptFailed" }, state("shown")),
		],
	},
	{
		name: "a crash under the fallback takes Show anyway away: the document is gone",
		apps: "both",
		steps: [
			...signIn("/"),
			at(COMMITTED, state("loading"), ...COMMIT_EFFECTS),
			at({ kind: "scriptFailed" }, state("loading"), sayHello),
			at({ kind: "scriptFailed" }, { state: "fallback", recovered: false, reason: "notReady" }),
			at({ kind: "crashed" }, { state: "fallback", recovered: false, reason: "notReady" }),
			at({ kind: "showAnyway" }, { state: "fallback", recovered: false, reason: "notReady" }),
			at({ kind: "signInStarted" }, state("connecting"), giveAgain, ask),
		],
	},
	{
		name: "a commit under the fallback sets what Show anyway would show: a blank document, then the Pi's page",
		apps: "both",
		steps: [
			...signIn("/"),
			at(COMMITTED, state("loading"), ...COMMIT_EFFECTS),
			at({ kind: "scriptFailed" }, state("loading"), sayHello),
			at({ kind: "scriptFailed" }, { state: "fallback", recovered: false, reason: "notReady" }),
			at(
				{ kind: "committed", document: false, settled: true },
				{ state: "fallback", recovered: false, reason: "notReady" },
			),
			at({ kind: "showAnyway" }, { state: "fallback", recovered: false, reason: "notReady" }),
			at(COMMITTED, { state: "fallback", recovered: false, reason: "notReady" }),
			at({ kind: "showAnyway" }, state("shown")),
		],
	},
	{
		name: "a failed script on a shown page: one fresh hello; delivered, a later failure asks again; failed, the page stays shown and asks no more",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "scriptFailed" }, state("shown"), sayHello),
			at({ kind: "delivered" }, state("shown")),
			at({ kind: "scriptFailed" }, state("shown"), sayHello),
			at({ kind: "scriptFailed" }, state("shown")),
			// The pointer scripts that follow every hello fail too: nothing more is asked until delivered or a commit.
			at({ kind: "scriptFailed" }, state("shown")),
			at({ kind: "scriptFailed" }, state("shown")),
			at({ kind: "delivered" }, state("shown")),
			at({ kind: "scriptFailed" }, state("shown"), sayHello),
		],
	},
	{
		name: "a script aborted by a navigation: owed to its end; a commit's hello carries it, an end without one asks once",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "navigationStarted" }, state("shown")),
			at({ kind: "scriptFailed" }, state("shown")),
			at({ kind: "navigationEnded", settled: true }, state("shown"), sayHello),
			at({ kind: "delivered" }, state("shown")),
			at({ kind: "navigationStarted" }, state("shown")),
			at({ kind: "scriptFailed" }, state("shown")),
			at(COMMITTED, state("loading"), ...COMMIT_EFFECTS),
			at({ kind: "navigationEnded", settled: true }, state("loading")),
		],
	},
	{
		name: "a navigation that ended unsettled may still commit: a failed script is owed, not asked again",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "navigationEnded", settled: false }, state("shown")),
			at({ kind: "scriptFailed" }, state("shown")),
			at({ kind: "navigationEnded", settled: true }, state("shown"), sayHello),
		],
	},
	{
		name: "a page that never says ready: after a while Reload and Show anyway, never an action of the app's",
		apps: "both",
		steps: [
			...signIn("/"),
			at(COMMITTED, state("loading"), ...COMMIT_EFFECTS),
			at({ kind: "slow" }, { state: "loading", recovered: false, slow: true }),
			at({ kind: "ready" }, state("shown")),
			at(COMMITTED, state("loading"), ...COMMIT_EFFECTS),
			at({ kind: "slow" }, { state: "loading", recovered: false, slow: true }),
			at({ kind: "showAnyway" }, state("shown")),
		],
	},
	{
		name: "a page with no sign-in says signedOut before its ready: the signed-out cover stays",
		apps: "both",
		steps: [
			...signIn("/"),
			at(COMMITTED, state("loading"), ...COMMIT_EFFECTS),
			at({ kind: "signedOut" }, state("signedOut")),
			at({ kind: "ready" }, state("signedOut")),
			at({ kind: "signInStarted" }, state("connecting"), giveAgain, ask),
		],
	},
	{
		name: "a signedOut heard during a navigation away waits for its end: an end without a commit applies it",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "navigationStarted" }, state("shown")),
			at({ kind: "signedOut" }, state("shown")),
			at({ kind: "navigationEnded", settled: true }, state("signedOut")),
		],
	},
	{
		name: "a signedOut heard during a navigation away waits for its end: a commit drops it, the next page speaks for itself",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "navigationStarted" }, state("shown")),
			at({ kind: "signedOut" }, state("shown")),
			at(COMMITTED, state("loading"), ...COMMIT_EFFECTS),
			at({ kind: "navigationEnded", settled: true }, state("loading")),
			at({ kind: "ready" }, state("shown")),
		],
	},
	{
		name: "a kept signedOut goes with Show anyway; the end without a commit then applies it",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "crashed" }, state("loading", true), giveAgain, { kind: "reload" }),
			at(COMMITTED, state("loading", true), ...COMMIT_EFFECTS),
			at({ kind: "navigationStarted" }, state("loading", true)),
			at({ kind: "signedOut" }, state("loading", true)),
			at({ kind: "lost" }, { state: "fallback", recovered: true, reason: "unreachable" }, giveAgain),
			at({ kind: "showAnyway" }, state("shown")),
			at({ kind: "navigationEnded", settled: true }, state("signedOut")),
		],
	},
	{
		name: "under the fallback a commit drops a kept signedOut: the next end leaves the page to Show anyway",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "crashed" }, state("loading", true), giveAgain, { kind: "reload" }),
			at(COMMITTED, state("loading", true), ...COMMIT_EFFECTS),
			at({ kind: "navigationStarted" }, state("loading", true)),
			at({ kind: "signedOut" }, state("loading", true)),
			at({ kind: "lost" }, { state: "fallback", recovered: true, reason: "unreachable" }, giveAgain),
			at(COMMITTED, { state: "fallback", recovered: true, reason: "unreachable" }),
			at({ kind: "navigationEnded", settled: true }, { state: "fallback", recovered: true, reason: "unreachable" }),
			at({ kind: "showAnyway" }, state("shown")),
		],
	},
	{
		name: "under the fallback an end without a commit applies a kept signedOut: Sign in, not Show anyway",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "crashed" }, state("loading", true), giveAgain, { kind: "reload" }),
			at(COMMITTED, state("loading", true), ...COMMIT_EFFECTS),
			at({ kind: "navigationStarted" }, state("loading", true)),
			at({ kind: "signedOut" }, state("loading", true)),
			at({ kind: "lost" }, { state: "fallback", recovered: true, reason: "unreachable" }, giveAgain),
			at({ kind: "navigationEnded", settled: true }, state("signedOut", true)),
		],
	},
	{
		name: "a crash drops a kept signedOut: a failed reload is the Pi lost, not signed out",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "navigationStarted" }, state("shown")),
			at({ kind: "signedOut" }, state("shown")),
			at({ kind: "crashed" }, state("loading", true), giveAgain, { kind: "reload" }),
			at({ kind: "navigationEnded", settled: true }, state("loading", true)),
			at({ kind: "lost" }, { state: "fallback", recovered: true, reason: "unreachable" }, giveAgain),
		],
	},
	{
		name: "a sign-in drops a kept signedOut: its route's load ending without a commit leaves the window loading",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "navigationStarted" }, state("shown")),
			at({ kind: "signedOut" }, state("shown")),
			at({ kind: "signInStarted" }, state("connecting"), giveAgain, ask),
			...signIn("/"),
			at({ kind: "navigationEnded", settled: true }, state("loading")),
		],
	},
	{
		name: "a crash under the fallback takes a kept signedOut with its document: the end keeps the fallback",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "crashed" }, state("loading", true), giveAgain, { kind: "reload" }),
			at(COMMITTED, state("loading", true), ...COMMIT_EFFECTS),
			at({ kind: "navigationStarted" }, state("loading", true)),
			at({ kind: "signedOut" }, state("loading", true)),
			at({ kind: "lost" }, { state: "fallback", recovered: true, reason: "unreachable" }, giveAgain),
			at({ kind: "crashed" }, { state: "fallback", recovered: true, reason: "unreachable" }),
			at({ kind: "navigationEnded", settled: true }, { state: "fallback", recovered: true, reason: "unreachable" }),
			at({ kind: "showAnyway" }, { state: "fallback", recovered: true, reason: "unreachable" }),
		],
	},
	{
		name: "a crash into the fallback takes a kept signedOut with its document",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "crashed" }, state("loading", true), giveAgain, { kind: "reload" }),
			at(COMMITTED, state("loading", true), ...COMMIT_EFFECTS),
			at({ kind: "navigationStarted" }, state("loading", true)),
			at({ kind: "signedOut" }, state("loading", true)),
			at({ kind: "crashed" }, { state: "fallback", recovered: true, reason: "crashed" }, giveAgain),
			at({ kind: "navigationEnded", settled: true }, { state: "fallback", recovered: true, reason: "crashed" }),
		],
	},
	{
		name: "a sign-in that fails into the fallback keeps no signedOut of the page before",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "navigationStarted" }, state("shown")),
			at({ kind: "signedOut" }, state("shown")),
			at({ kind: "lost" }, state("waitingForPi", true), giveAgain, wait),
			at({ kind: "waited" }, state("connecting", true), ask),
			at({ kind: "connected" }, state("opening", true), { kind: "open" }),
			at({ kind: "navigationEnded", settled: true }, { state: "fallback", recovered: true, reason: "unreachable" }),
			at({ kind: "navigationEnded", settled: true }, { state: "fallback", recovered: true, reason: "unreachable" }),
		],
	},
	{
		name: "a late signedOut of a crashed document counts for nothing: the reload's page is shown",
		apps: "both",
		steps: [
			...signIn("/"),
			...show(),
			at({ kind: "crashed" }, state("loading", true), giveAgain, { kind: "reload" }),
			at({ kind: "signedOut" }, state("loading", true)),
			...show(true),
		],
	},
	{
		name: "the page says it has no sign-in: the signed-out cover; Sign in starts a sign-in with the kept route",
		apps: "both",
		route: "/w/pi",
		steps: [
			...signIn("/w/pi"),
			...show(),
			at({ kind: "signedOut" }, state("signedOut")),
			at({ kind: "crashed" }, state("signedOut")),
			at({ kind: "signInStarted" }, state("connecting"), giveAgain, ask),
			...signIn("/w/pi"),
		],
	},
	{
		name: "WebView2's browser process gone while measuring: the load once measured makes the new web view, and owes no hello",
		apps: "windows",
		steps: [
			...signIn("/").slice(0, 3),
			at({ kind: "checked", result: "valid", measured: false }, state("measuring")),
			// A document of the dead web view committed meanwhile: the hello it was owed goes with it.
			at(COMMITTED, state("measuring")),
			at({ kind: "browserGone" }, state("measuring")),
			at({ kind: "browserGone" }, state("measuring")),
			at({ kind: "measured" }, state("loading"), { kind: "recreate" }, load("/")),
			...show(),
		],
	},
	{
		name: "WebView2's browser process gone under the fallback: no Show anyway, and no new web view until the person's Reload",
		apps: "windows",
		steps: [
			...signIn("/"),
			at(COMMITTED, state("loading"), ...COMMIT_EFFECTS),
			at({ kind: "scriptFailed" }, state("loading"), sayHello),
			at({ kind: "scriptFailed" }, { state: "fallback", recovered: false, reason: "notReady" }),
			at({ kind: "browserGone" }, { state: "fallback", recovered: false, reason: "notReady" }),
			at({ kind: "showAnyway" }, { state: "fallback", recovered: false, reason: "notReady" }),
			// A browser that ends at each start: nothing is made again until the person asks.
			at({ kind: "browserGone" }, { state: "fallback", recovered: false, reason: "notReady" }),
			at({ kind: "signInStarted" }, state("connecting"), giveAgain, { kind: "recreate" }, ask),
		],
	},
	{
		name: "WebView2's browser process gone: a new web view loads the route; a page shown gives the recovery back",
		apps: "windows",
		steps: [
			...signIn("/"),
			...show(),
			at(
				{ kind: "browserGone", route: "/w/pi/s/1" },
				state("loading", true),
				giveAgain,
				{ kind: "recreate" },
				load("/w/pi/s/1"),
			),
			...show(true),
		],
	},
	{
		name: "WebView2's browser process gone twice before a page is shown: the fallback; the person's Reload makes the new web view",
		apps: "windows",
		steps: [
			...signIn("/"),
			...show(),
			at(
				{ kind: "browserGone", route: "/w/pi" },
				state("loading", true),
				giveAgain,
				{ kind: "recreate" },
				load("/w/pi"),
			),
			at({ kind: "browserGone" }, { state: "fallback", recovered: true, reason: "crashed" }, giveAgain),
			at({ kind: "signInStarted", route: "/w/pi" }, state("connecting"), giveAgain, { kind: "recreate" }, ask),
			...signIn("/w/pi"),
		],
	},
	{
		name: "a run started again during a sign-in starts it over, the restored route kept",
		apps: "mac",
		route: "/w/pi",
		steps: [
			at({ kind: "runStarted" }, state("connecting"), giveAgain, ask),
			at({ kind: "noPi" }, state("waitingForPi"), wait),
			at({ kind: "runStarted" }, state("connecting"), giveAgain, ask),
			...signIn("/w/pi").slice(0, 3),
			at({ kind: "runStarted" }, state("connecting"), giveAgain, ask),
			...signIn("/w/pi"),
			...show(),
		],
	},
	{
		name: "a run started again during a sign-in keeps the recovery: the next failure is the fallback",
		apps: "mac",
		steps: [
			...signIn("/").slice(0, 3),
			at({ kind: "checked", result: "failed", measured: true }, state("waitingForPi", true), wait),
			at({ kind: "runStarted" }, state("connecting", true), giveAgain, ask),
			...signIn("/", true).slice(0, 3),
			at(
				{ kind: "checked", result: "failed", measured: true },
				{ state: "fallback", recovered: true, reason: "unreachable" },
			),
			at({ kind: "runStarted" }, { state: "fallback", recovered: true, reason: "unreachable" }),
		],
	},
	{
		name: "a run started again in opening keeps no document of the sign-in before",
		apps: "mac",
		steps: [
			at({ kind: "connected" }, state("opening"), { kind: "open" }),
			at(COMMITTED, state("opening")),
			at({ kind: "runStarted" }, state("connecting"), giveAgain, ask),
			at({ kind: "connected" }, state("opening"), { kind: "open" }),
			at({ kind: "navigationEnded", settled: true }, state("waitingForPi", true), wait),
		],
	},
	{
		name: "a run started again while redeeming starts over: a refused link is redeemed once more before the fallback",
		apps: "mac",
		steps: [
			...signIn("/").slice(0, 3),
			at({ kind: "checked", result: "refused", measured: true }, state("redeeming"), { kind: "redeem" }),
			at({ kind: "redeemed", result: "refused", measured: true }, state("redeeming"), { kind: "redeem" }),
			at({ kind: "runStarted" }, state("connecting"), giveAgain, ask),
			...signIn("/").slice(0, 3),
			at({ kind: "checked", result: "refused", measured: true }, state("redeeming"), { kind: "redeem" }),
			at({ kind: "redeemed", result: "refused", measured: true }, state("redeeming"), { kind: "redeem" }),
			at(
				{ kind: "redeemed", result: "refused", measured: true },
				{ state: "fallback", recovered: false, reason: "signInRefused" },
			),
		],
	},
	{
		name: "a run started again outside a sign-in leaves the window as it is, a hello owed included",
		apps: "mac",
		route: "/w/pi",
		steps: [
			...signIn("/w/pi").slice(0, 3),
			at({ kind: "checked", result: "valid", measured: false }, state("measuring")),
			at(COMMITTED, state("measuring")),
			at({ kind: "runStarted" }, state("measuring")),
			at({ kind: "measured" }, state("loading"), load("/w/pi"), sayHello),
			at(COMMITTED, state("loading"), ...COMMIT_EFFECTS),
			at({ kind: "runStarted" }, state("loading")),
			at({ kind: "ready" }, state("shown")),
			at({ kind: "runStarted" }, state("shown")),
			at({ kind: "signedOut" }, state("signedOut")),
			at({ kind: "runStarted" }, state("signedOut")),
		],
	},
];
