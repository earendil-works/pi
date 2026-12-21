// `pi.json`'s layers as the policy compile takes them (`policy.ts`): each layer's read tagged into a `LayerInput` (a
// kind's values and lock from every layer, its restrictions from device policy's), its matchers from the file's shape
// into tagged ones. The config read validated them already (a URL by a real parse, a
// folder made canonical), so nothing here waits; a layer that turned unreadable keeps what the config held for it, and
// one with nothing held restricts every restrictable kind until a good read.

import type { ConfigLayer, JsonValue } from "@earendil-works/pi-roam/v1";
import type { LayerRead } from "@earendil-works/pi-roam/v1/server";
import type { AdminPiConfig, FileMatcher, PiConfig } from "../config/pi-config.ts";
import type { KindEntry, LayerInput, Matcher } from "./policy-compile.ts";

/** How a layer was read, as the policy report shows it. */
export type LayerReadState = "read" | "absent" | "held" | "unreadable";

/** A layer as the compile takes it (`input`), and how it was read (`state`). */
export type LayerTaken = { readonly input: LayerInput; readonly state: LayerReadState };

/** Device policy's read `read` as the compile takes it (see the file's head). */
export function adminInputOf(read: LayerRead<AdminPiConfig>): LayerTaken {
	return taken("admin", read, entriesOf);
}

/** The Pi's own `pi.json` read `read` as the compile takes it: it never restricts, so its entries are values and locks. */
export function piInputOf(read: LayerRead<PiConfig>): LayerTaken {
	return taken("pi", read, (value) => {
		if (value.kinds === undefined) return NO_KINDS;
		const kinds: Record<string, KindEntry> = {};
		for (const [key, entry] of Object.entries(value.kinds)) kinds[key] = valuesOf(entry);
		return kinds;
	});
}

/** A `kinds` entry's value and lock, as set. */
function valuesOf(entry: { readonly value?: Readonly<Record<string, unknown>>; readonly lock?: boolean }): KindEntry {
	return {
		// A file's value: JSON, as its schema read it.
		...(entry.value === undefined ? {} : { value: entry.value as Readonly<Record<string, JsonValue>> }),
		...(entry.lock === undefined ? {} : { lock: entry.lock }),
	};
}

/** Layer `layer`'s read `read`, its value's entries taken by `kindsOf`. */
function taken<T>(
	layer: ConfigLayer,
	read: LayerRead<T>,
	kindsOf: (value: T) => Readonly<Record<string, KindEntry>>,
): LayerTaken {
	const label = LABELS[layer];
	switch (read.kind) {
		case "read":
			return { input: { layer, label, kinds: kindsOf(read.value), unreadable: undefined }, state: "read" };
		case "absent":
			return { input: { layer, label, kinds: NO_KINDS, unreadable: undefined }, state: "absent" };
		case "unreadable":
			if (read.held !== undefined)
				return { input: { layer, label, kinds: kindsOf(read.held.value), unreadable: undefined }, state: "held" };
			return { input: { layer, label, kinds: NO_KINDS, unreadable: `${label} can't be read` }, state: "unreadable" };
	}
}

/** Each layer's file as people read it. */
const LABELS: Readonly<Record<ConfigLayer, string>> = {
	admin: "device policy",
	organization: "the organization's policy",
	pi: "pi.json",
};

/** No `kinds` entries. */
const NO_KINDS: Readonly<Record<string, KindEntry>> = {};

/** Device policy's `kinds` entries: their values and locks, and their restrictions, tagged. */
function entriesOf(value: AdminPiConfig): Readonly<Record<string, KindEntry>> {
	if (value.kinds === undefined) return NO_KINDS;
	const kinds: Record<string, KindEntry> = {};
	for (const [key, entry] of Object.entries(value.kinds)) {
		const { make, allow, deny } = entry;
		kinds[key] = {
			...valuesOf(entry),
			...(make === undefined ? {} : { make }),
			...(allow === undefined ? {} : { allow: allow.map(matcherOf) }),
			...(deny === undefined ? {} : { deny: deny.map(matcherOf) }),
		};
	}
	return kinds;
}

/** A matcher in the file's shape, tagged. */
function matcherOf(matcher: FileMatcher): Matcher {
	// The file's shape tells its two forms apart by their fields: a trust boundary (a file), checked by the admin schema.
	if ("url" in matcher) return { kind: "url", url: matcher.url };
	return {
		kind: "command",
		command: matcher.command,
		...(matcher.args === undefined ? {} : { args: matcher.args }),
		...(matcher.folder === undefined ? {} : { folder: matcher.folder }),
	};
}
