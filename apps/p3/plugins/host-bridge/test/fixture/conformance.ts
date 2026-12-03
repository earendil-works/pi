// The bridge's conformance cases (ERNDL-1474, section 8), written once here and given to every host as
// `conformance.json` (`build.ts`): how a side takes each message the other sends (`take`, `ignore` quietly, `report`,
// or `foreign`: a page `hello` in another version), which route keys are the page's own, and traces of the core's host
// rules: what a host covers and sends for each event. The page side's test checks the page's readers and the reference
// host (`reference-host.ts`) against them (`../fixture.test.ts`); each host's own tests check its implementation.

import type { HostEvent, HostSend } from "./reference-host.ts";

/** How a side takes a message: as `Reading`'s kinds (`bridge.ts`). */
export type Expect = "take" | "ignore" | "report" | "foreign";

/** A message one side sends and how the other takes it. */
export type MessageCase = { readonly name: string; readonly message: unknown; readonly expect: Expect };

/** One step of a trace: an event, then whether the page is covered and what the host sent for it. */
export type TraceStep = {
	readonly event: HostEvent;
	readonly covered: boolean;
	readonly sends: readonly HostSend[];
};

/**
 * A trace of the host's core rules from a host's start (covered, its numbers at 0, its values measured): `any` host,
 * or the `app`s only (a commit is theirs).
 */
export type Trace = { readonly name: string; readonly hosts: "any" | "app"; readonly steps: readonly TraceStep[] };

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
	{ name: "ready numbered -1", message: { kind: "ready", version: 1, sequence: -1 }, expect: "report" },
	{ name: "ready numbered 2^53", message: { kind: "ready", version: 1, sequence: PAST }, expect: "report" },
	{ name: "ready without a number", message: { kind: "ready", version: 1 }, expect: "report" },
	{ name: "bye with a field more", message: { kind: "bye", version: 1, reason: "x" }, expect: "report" },
	{
		name: "route with a title of 257 characters",
		message: { kind: "route", version: 1, key: "/", title: "t".repeat(257), entry: "replace" },
		expect: "report",
	},
	// Lengths are code points, as JSON Schema counts them, a lone surrogate one (the Windows app's review, round 1).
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

/** A step that leaves the page covered or shown, sending `sends`. */
const step = (event: HostEvent, covered: boolean, ...sends: HostSend[]): TraceStep => ({ event, covered, sends });

const HELLO = page({ kind: "hello", appearance: "system" });
const ready = (sequence: number) => page({ kind: "ready", sequence });
const hello = (sequence: number): HostSend => ({ kind: "hello", sequence });
const COMMIT: HostEvent = { kind: "commit" };
const CHANGED: HostEvent = { kind: "values-changed" };

/** The host's core rules (ERNDL-1474, section 4), as traces from a host's start. */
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
];
