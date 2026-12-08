// A one-per-place kind at a place (target §3 `onePerPlace`, §18 Settings' "<Kind> here"): such kinds add up (every one
// on the path applies, Pi's first and the nearest last) but a place holds at most one. Settings shows the one here
// (edited there) or, with none here and the kind in `makes`, Add one here; then the ones from above, read-only, each
// hideable as any additive thing. Pure, so it is one test. Data only.

import type { KindName } from "@earendil-works/p4/v1";
import type { ThingListRow } from "./lists.ts";

/** A one-per-place kind at a place (see the file's head). */
export type OnePerPlaceState = {
	/** The one living here, if any. */
	readonly here: ThingListRow | undefined;
	/** The ones from above, shown and hidden here, nearest last. */
	readonly above: readonly ThingListRow[];
	/** None here and the kind in `makes`: Add one here. */
	readonly add: boolean;
};

/** The state of one-per-place kind `kind` at the place `rows` list (nearest last), for a reader offered `makes` there. */
export function onePerPlaceStateOf(
	rows: readonly ThingListRow[],
	kind: KindName,
	makes: readonly KindName[],
): OnePerPlaceState {
	const own = rows.filter((row) => row.kind === kind);
	const here = own.find((row) => row.from === null);
	return { here, above: own.filter((row) => row.from !== null), add: here === undefined && makes.includes(kind) };
}
