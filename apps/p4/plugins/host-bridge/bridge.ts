// The host bridge's wire format, as ERNDL-1474 specifies it (the one spec every host implements: the macOS app, the
// Windows app, the Radius shell; this file is its schemas, the spec its rules). The host shows the page and tells it
// where its own controls cover it; the page tells the host when it is on screen and its light or dark preference.
//
// The core, every host:
//
//   page → host  hello       { appearance }                        this document's bridge started
//   host → page  hello       { sequence, values, capabilities }    the values, numbered; asks for `ready`
//   page → host  ready       { sequence }                          those values (or newer) are on screen
//   host → page  values      { sequence, values }                  the values changed; not answered
//   page → host  appearance  { preference }                        the light or dark preference changed
//   page → host  bye         {}                                    this document's bridge ends
//
// Capabilities, which the host names in its `hello` and the page uses only then: `pointer` (the apps: the page answers
// the host's pointer in the titlebar area with the control there, `controls.ts`) and `route` (Radius: the page reports
// its route, the host moves it with `navigate`, `route.ts`). The values may carry `linkBase` (Radius: where links
// opened outside the page go, `links.ts`).
//
// Every message says `version`. A message in another version is ignored quietly, a kind this side does not know too
// (a capability's message reaching a side that does not speak it); a known kind that does not fit is ignored and
// reported. Objects are closed. Lengths are CSS pixels of the layout viewport. The format is version 1, changed in
// place until it is frozen (ERNDL-1474, section 9).

import {
	arr,
	checkValue,
	int,
	lit,
	nul,
	num,
	obj,
	opt,
	type Schema,
	type Static,
	str,
	union,
} from "@earendil-works/p4/v1";

/** The bridge's version, which every message says. */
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

/** The event the app dispatches on `window` with each of its messages. */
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
 * What the host gives the page (ERNDL-1474, section 3), modelled on Apple's safe areas: `insets`, the distance from
 * each edge that full-width content and UI keep out of; `titlebarArea` (Window Controls Overlay), the usable span of
 * the top bar beside the host's controls (height 0: none); `regions`, the unusable areas, each host control's
 * rectangle by id (where, never what); `linkBase` (Radius only), where a link the person opens outside the page goes.
 */
export const Values = obj({
	insets: obj({ top: Length, right: Length, bottom: Length, left: Length }),
	titlebarArea: Rect,
	regions: arr(obj({ id: str({ min: 1, max: 64 }), x: Length, y: Length, width: Length, height: Length }), {
		max: 16,
	}),
	linkBase: opt(str({ min: 1, max: 2_048 })),
});

/** What the host gives the page. */
export type Values = Static<typeof Values>;

/** A number the host gives: a values number (`sequence`) or a pointer's (`ask`), growing, never starting again. */
const Sequence = int({ min: 0, max: Number.MAX_SAFE_INTEGER });

/** The most code points a route's key has (ERNDL-1474, section 2: lengths are code points, a lone surrogate one). */
const KEY_MAX = 2_048;

/** The most code points a route's title has. */
export const TITLE_MAX = 256;

/** A route's key: the path and query of a page of the Pi's own (`isRouteKey` checks the rest). */
const Key = str({ min: 1, max: KEY_MAX });

/** The page's light or dark preference: the system's scheme, or one forced. */
export const Appearance = union([lit("system"), lit("light"), lit("dark")]);

/** The page's light or dark preference. */
export type Appearance = Static<typeof Appearance>;

/** How a move changed the page's history: it added an entry (`push`), or it added none (`replace`). */
export const RouteEntry = union([lit("push"), lit("replace")]);

/** How a move changed the page's history. */
export type RouteEntry = Static<typeof RouteEntry>;

/** The capabilities this page speaks (a host may name others: the page ignores them). */
export type Capability = "pointer" | "route";

/**
 * The host's message to the page: its `hello` (the values numbered `sequence`, the capabilities it speaks; the page
 * owes `ready`), a change of the values (`values`), the pointer in the titlebar area at `at` or gone (`pointer`,
 * numbered `ask`; capability `pointer`), or the route to show, in a new history entry or the current one (`navigate`;
 * capability `route`).
 */
export const HostMessage = union([
	obj({
		kind: lit("hello"),
		version: lit(VERSION),
		sequence: Sequence,
		values: Values,
		capabilities: arr(str({ min: 1, max: 64 }), { max: 16 }),
	}),
	obj({ kind: lit("values"), version: lit(VERSION), sequence: Sequence, values: Values }),
	obj({ kind: lit("pointer"), version: lit(VERSION), ask: Sequence, at: union([Point, nul()]) }),
	obj({ kind: lit("navigate"), version: lit(VERSION), key: Key, entry: RouteEntry }),
]);

/** The host's message to the page. */
export type HostMessage = Static<typeof HostMessage>;

/**
 * The page's message to the host: its `hello` with its preference; `ready`, the values numbered `sequence` (or newer)
 * applied and a frame with them on screen; `appearance`, the preference changed; `bye`, this document's bridge ends
 * (the document is hidden, or the plugin stops); `pointer`, the control at the point of the host's pointer numbered
 * `ask` or none (capability `pointer`); `route`, where the page is, its title, and whether its move added a history
 * entry (capability `route`).
 */
export const PageMessage = union([
	obj({ kind: lit("hello"), version: lit(VERSION), appearance: Appearance }),
	obj({ kind: lit("ready"), version: lit(VERSION), sequence: Sequence }),
	obj({ kind: lit("appearance"), version: lit(VERSION), preference: Appearance }),
	obj({ kind: lit("bye"), version: lit(VERSION) }),
	obj({
		kind: lit("pointer"),
		version: lit(VERSION),
		sequence: Sequence,
		ask: Sequence,
		control: union([Rect, nul()]),
	}),
	obj({ kind: lit("route"), version: lit(VERSION), key: Key, title: str({ max: TITLE_MAX }), entry: RouteEntry }),
]);

/** The page's message to the host. */
export type PageMessage = Static<typeof PageMessage>;

/**
 * How a side takes a message the other sent (ERNDL-1474, section 8): `take` it (its shape checked); `ignore` it quietly
 * (another version, or a kind this side does not know); `report` it (a known kind that does not fit, `why`); or, for a
 * host only, `foreign`: a page `hello` in another version (the page speaks no bridge the host speaks).
 */
export type Reading<T> =
	| { readonly kind: "take"; readonly message: T }
	| { readonly kind: "ignore" }
	| { readonly kind: "report"; readonly why: string }
	| { readonly kind: "foreign"; readonly version: number };

/**
 * How the page takes `value`, whatever its host sent (a trust boundary): its shape, and then the values' region ids,
 * unique within one message (ERNDL-1474, section 3), which a schema cannot say.
 */
export function readHostMessage(value: unknown): Reading<HostMessage> {
	const reading = read<HostMessage>(value, HOST_KINDS, HostMessage);
	if (reading.kind !== "take") return reading;
	const message = reading.message;
	if (message.kind !== "hello" && message.kind !== "values") return reading;
	const repeated = repeatedRegion(message.values);
	return repeated === undefined ? reading : { kind: "report", why: `/values/regions: the id ${repeated} repeats` };
}

/** The first region id `values` names twice, or `undefined` when each is named once. */
function repeatedRegion(values: Values): string | undefined {
	const ids = new Set<string>();
	for (const { id } of values.regions) {
		if (ids.has(id)) return id;
		ids.add(id);
	}
	return undefined;
}

/** How a host takes `value`, whatever the page sent (a trust boundary; hosts in other languages follow it). */
export function readPageMessage(value: unknown): Reading<PageMessage> {
	if (!inThisVersion(value)) {
		// Feature detection at the trust boundary: a `hello` names its version whatever its shape.
		const hello = value as { readonly kind?: unknown; readonly version?: unknown } | null;
		if (typeof hello === "object" && hello?.kind === "hello" && Number.isSafeInteger(hello.version))
			return { kind: "foreign", version: hello.version as number };
	}
	return read(value, PAGE_KINDS, PageMessage);
}

/** The kinds of `HostMessage`. */
const HOST_KINDS: ReadonlySet<string> = new Set<HostMessage["kind"]>(["hello", "values", "pointer", "navigate"]);

/** The kinds of `PageMessage`. */
const PAGE_KINDS: ReadonlySet<string> = new Set<PageMessage["kind"]>([
	"hello",
	"ready",
	"appearance",
	"bye",
	"pointer",
	"route",
]);

/** `value` read against `schema`, a message of one of `kinds` in this version. */
function read<T>(value: unknown, kinds: ReadonlySet<string>, schema: Schema): Reading<T> {
	if (!inThisVersion(value)) return IGNORE;
	// In this version: an object with a `version` (`inThisVersion`).
	const kind: unknown = (value as { readonly kind?: unknown }).kind;
	if (typeof kind !== "string" || !kinds.has(kind)) return IGNORE;
	const why = checkValue(schema, value);
	// Checked against `schema`, whose type is `T`.
	return why === undefined ? { kind: "take", message: value as T } : { kind: "report", why };
}

/** A message ignored quietly. */
const IGNORE = { kind: "ignore" } as const;

/** A message on the framed transport: the envelope that keeps the bridge's messages apart from other `postMessage`s. */
export type Framed = { readonly channel: typeof CHANNEL; readonly message: HostMessage | PageMessage };

/**
 * Whether `key` is a route of the page's own a host may name: a plain absolute path with an optional query, at most
 * 2,048 code points (as the schema counts the key), no `//` at its start, no backslash, control character or fragment,
 * no `.` or `..` segment (also encoded), so it never leaves the page's origin. Both sides check it with the same rule
 * (the fixture's route keys, `test/fixture/conformance.json`).
 */
export function isRouteKey(key: string): boolean {
	if (codePointsEnd(key, KEY_MAX) < key.length || !key.startsWith("/") || key.startsWith("//")) return false;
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

/** `text`'s first `max` code points (a lone surrogate one, as JSON Schema counts): whole when it has no more. */
export function codePointsPrefix(text: string, max: number): string {
	return text.slice(0, codePointsEnd(text, max));
}

/**
 * Where `text`'s first `max` code points end, in UTF-16 units: at most `2 * max` of them are read, never the rest of an
 * overlong text. A text of at most `max` units has at most `max` code points: nothing is read.
 */
function codePointsEnd(text: string, max: number): number {
	if (text.length <= max) return text.length;
	let end = 0;
	for (let count = 0; count < max && end < text.length; count++) {
		const unit = text.charCodeAt(end);
		const low = end + 1 < text.length ? text.charCodeAt(end + 1) : 0;
		// A high surrogate followed by a low one is one code point; any other unit is one too.
		end += unit >= 0xd800 && unit <= 0xdbff && low >= 0xdc00 && low <= 0xdfff ? 2 : 1;
	}
	return end;
}
