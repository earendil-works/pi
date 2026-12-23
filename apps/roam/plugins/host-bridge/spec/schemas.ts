// The wire format's schemas (`README.md`, "Messages" and "Values"), one source for both sides: the page reads the
// host's messages with `readHostMessage`, and a host follows `readPageMessage` (the reference host runs it).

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
} from "@earendil-works/pi-roam/v1";
import { NATIVE_HOST_MESSAGES, NATIVE_PAGE_MESSAGES, nativeHostFault, nativePageFault } from "./native.ts";
import { CAPABILITIES_MAX, CAPABILITY_NAME_MAX, codePointsEnd, inThisVersion, VERSION } from "./wire.ts";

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

/**
 * What the host gives the page (`README.md`, "Values"), modelled on Apple's safe areas: `insets`, the distance from
 * each edge that full-width content and UI keep out of; `titlebarArea` (Window Controls Overlay), the usable span of
 * the top bar beside the host's controls (height 0: none); `titlebarAreaInsetRight`, the distance from the titlebar
 * area's right edge to the viewport's (optional: it stays put while a window resizes, `README.md`, "Values");
 * `regions`, the unusable areas, each host control's rectangle by id (where, never what); `linkBase` (Radius only),
 * where a link the person opens outside the page goes.
 */
export const Values = obj({
	insets: obj({ top: Length, right: Length, bottom: Length, left: Length }),
	titlebarArea: Rect,
	titlebarAreaInsetRight: opt(Length),
	regions: arr(obj({ id: str({ min: 1, max: 64 }), x: Length, y: Length, width: Length, height: Length }), {
		max: 16,
	}),
	linkBase: opt(str({ min: 1, max: 2_048 })),
});

/** What the host gives the page. */
export type Values = Static<typeof Values>;

/** A number the host gives, a values number (`sequence`) or a pointer's (`ask`): from 1, growing, never restarting. */
const Sequence = int({ min: 1, max: Number.MAX_SAFE_INTEGER });

/** The most code points a route's key has (a lone surrogate one). */
const KEY_MAX = 2_048;

/** The most code points a route's title has. */
export const TITLE_MAX = 256;

/** A route's key: the path and query of a page of the Pi's own (`isRouteKey` checks the rest). */
const Key = str({ min: 1, max: KEY_MAX });

/**
 * Whether `key` is a route of the page's own a host may name: a plain absolute path with an optional query, at most
 * 2,048 code points (as the schema counts the key), no `//` at its start, no backslash, control character or fragment,
 * no `.` or `..` segment (also encoded), so it never leaves the page's origin. Both sides check it with the same rule
 * (`conformance.ts`'s route keys).
 */
export function isRouteKey(key: string): boolean {
	if (codePointsEnd(key, KEY_MAX) < key.length || !key.startsWith("/") || key.startsWith("//")) return false;
	// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it refuses.
	if (/[\\#\u0000-\u001f\u007f]/u.test(key)) return false;
	const [path = ""] = key.split("?", 1);
	// machine-paths: a key's URL path, never a machine's.
	return path.split("/").every((segment) => {
		try {
			const decoded = decodeURIComponent(segment);
			return decoded !== "." && decoded !== ".." && !decoded.includes("\\");
		} catch {
			return false;
		}
	});
}

/** The page's light or dark preference: the system's scheme, or one forced. */
export const Appearance = union([lit("system"), lit("light"), lit("dark")]);

/** The page's light or dark preference. */
export type Appearance = Static<typeof Appearance>;

/** How a move changed the page's history: it added an entry (`push`), or it added none (`replace`). */
export const RouteEntry = union([lit("push"), lit("replace")]);

/** How a move changed the page's history. */
export type RouteEntry = Static<typeof RouteEntry>;

/** The capabilities this page speaks (a host may name others: the page ignores them); a phone app's from `haptic` on. */
export type Capability = "pointer" | "route" | "signIn" | "fileDrag" | "haptic" | "share" | "keys" | "compose";

/** The most files one drag offers the host. */
export const DRAG_FILES_MAX = 100;

/** A file's id within its drag: the page's, opaque to the host. */
const FileId = str({ min: 1, max: 64 });

/**
 * A file's name as the host writes it where the drag is dropped: 1 to 255 code points, no `/` or NUL, never `.` or
 * `..` (the host still names the file within its destination's folder only).
 */
export const FileName = str({ min: 1, max: 255, pattern: "^(?!\\.\\.?$)[^/\\u0000]+$" });

/** The longest download address the page answers. */
const URL_MAX = 8_192;

/**
 * The host's message to the page: its `hello` (the values numbered `sequence`, the capabilities it speaks; the page
 * owes `ready`), a change of the values (`values`), the pointer in the titlebar area at `at` or gone (`pointer`,
 * numbered `ask`; capability `pointer`), the route to show, in a new history entry or the current one (`navigate`;
 * capability `route`), a question for the download address of file `file` of the page's latest drag (`download`,
 * numbered `ask`; capability `fileDrag`), or where the page's own drag the host carries is over the page (`over`, at
 * `at`, or `null`: it left) and dropped on it (`drop`, at `at`; capability `fileDrag`). A phone app's are
 * `NATIVE_HOST_MESSAGES`: the key tapped (`key`), what was shared into the app (`compose`),
 * and what the person discarded of it (`discard`).
 */
export const HostMessage = union([
	obj({
		kind: lit("hello"),
		version: lit(VERSION),
		sequence: Sequence,
		values: Values,
		capabilities: arr(str({ min: 1, max: CAPABILITY_NAME_MAX }), { max: CAPABILITIES_MAX }),
	}),
	obj({ kind: lit("values"), version: lit(VERSION), sequence: Sequence, values: Values }),
	obj({ kind: lit("pointer"), version: lit(VERSION), ask: Sequence, at: union([Point, nul()]) }),
	obj({ kind: lit("navigate"), version: lit(VERSION), key: Key, entry: RouteEntry }),
	obj({ kind: lit("download"), version: lit(VERSION), ask: Sequence, file: FileId }),
	obj({ kind: lit("over"), version: lit(VERSION), at: union([Point, nul()]) }),
	obj({ kind: lit("drop"), version: lit(VERSION), at: Point }),
	...NATIVE_HOST_MESSAGES,
]);

/** The host's message to the page. */
export type HostMessage = Static<typeof HostMessage>;

/**
 * The page's message to the host: its `hello` with its preference; `ready`, the values numbered `sequence` (or newer)
 * applied and a frame with them on screen; `appearance`, the preference changed; `bye`, this document's bridge ends
 * (the document is hidden, or the plugin stops); `pointer`, the control at the point of the host's pointer numbered
 * `ask` or none (capability `pointer`); `route`, where the page is, its title, and whether its move added a history
 * entry (capability `route`); `signedOut`, the page has no sign-in, numbered as the host `hello` it answers, which a
 * host takes as it takes `ready` (capability `signIn`); `drag`, the drag starting in the document carries `files`, each
 * by its id and name (capability `fileDrag`); `download`, the answer to the host's `download` numbered `ask`: the
 * file's single-use download address on the page's origin, or `null` (capability `fileDrag`). To a phone app
 * `NATIVE_PAGE_MESSAGES`: `haptic`, `share`, `keys`, and `composed`, the answer to `compose`.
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
	obj({ kind: lit("signedOut"), version: lit(VERSION), sequence: Sequence }),
	obj({
		kind: lit("drag"),
		version: lit(VERSION),
		files: arr(obj({ file: FileId, name: FileName }), { min: 1, max: DRAG_FILES_MAX }),
	}),
	obj({
		kind: lit("download"),
		version: lit(VERSION),
		ask: Sequence,
		url: union([str({ min: 1, max: URL_MAX }), nul()]),
	}),
	...NATIVE_PAGE_MESSAGES,
]);

/** The page's message to the host. */
export type PageMessage = Static<typeof PageMessage>;

/**
 * How a side takes a message the other sent: `take` it (its shape checked); `ignore` it quietly
 * (another version, or a kind this side does not know); `report` it (a known kind that does not fit, `why`); or, for a
 * host only, `foreign`: a page `hello` in another version (the page speaks no bridge the host speaks).
 */
export type Reading<T> =
	| { readonly kind: "take"; readonly message: T }
	| { readonly kind: "ignore" }
	| { readonly kind: "report"; readonly why: string }
	| { readonly kind: "foreign"; readonly version: number };

/** The kinds of `HostMessage`. */
const HOST_KINDS: ReadonlySet<string> = new Set<HostMessage["kind"]>([
	"hello",
	"values",
	"pointer",
	"navigate",
	"download",
	"over",
	"drop",
	"key",
	"compose",
	"discard",
]);

/**
 * How the page takes `value`, whatever its host sent (a trust boundary): its shape, and then what a schema cannot say:
 * the values' region ids unique within one message, a phone app's messages' limits (`nativeHostFault`).
 */
export function readHostMessage(value: unknown): Reading<HostMessage> {
	const reading = read<HostMessage>(value, HOST_KINDS, HostMessage);
	if (reading.kind !== "take") return reading;
	const message = reading.message;
	switch (message.kind) {
		case "hello":
		case "values": {
			const repeated = repeatedRegion(message.values);
			return repeated === undefined
				? reading
				: { kind: "report", why: `/values/regions: the id ${repeated} repeats` };
		}
		case "key":
		case "compose":
		case "discard":
			return fitting(reading, nativeHostFault(message));
		default:
			return reading;
	}
}

/** `reading`, or its report when its message still has a `fault`. */
function fitting<T>(reading: Reading<T>, fault: string | undefined): Reading<T> {
	return fault === undefined ? reading : { kind: "report", why: fault };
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

/** The kinds of `PageMessage`. */
const PAGE_KINDS: ReadonlySet<string> = new Set<PageMessage["kind"]>([
	"hello",
	"ready",
	"appearance",
	"bye",
	"pointer",
	"route",
	"signedOut",
	"drag",
	"download",
	"haptic",
	"share",
	"keys",
	"composed",
]);

/** How a host takes `value`, whatever the page sent (a trust boundary; hosts in other languages follow it). */
export function readPageMessage(value: unknown): Reading<PageMessage> {
	if (!inThisVersion(value)) {
		// Feature detection at the trust boundary: a `hello` names its version whatever its shape.
		const hello = value as { readonly kind?: unknown; readonly version?: unknown } | null;
		if (typeof hello === "object" && hello?.kind === "hello" && Number.isSafeInteger(hello.version))
			return { kind: "foreign", version: hello.version as number };
	}
	const reading = read<PageMessage>(value, PAGE_KINDS, PageMessage);
	if (reading.kind !== "take") return reading;
	const message = reading.message;
	switch (message.kind) {
		case "share":
		case "keys":
			return fitting(reading, nativePageFault(message));
		default:
			return reading;
	}
}

/** A message ignored quietly. */
const IGNORE = { kind: "ignore" } as const;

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
