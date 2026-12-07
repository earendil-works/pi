// A one-per-place kind at a place (target §3 `onePerPlace`, §18 Settings' "<Kind> here", the coding app's one-per-place
// sections): such kinds add up (every one on the path applies, Pi's first and the nearest last) but a place holds at
// most one. Settings shows the one here (edited there, Remove with Move unless fixed) or, with none here and the kind in
// `makes`, Add one here (it adds to the ones above, copying nothing); then the ones from above in path order, read-only,
// each hideable as any additive thing (Hide, and Show on a hidden one, with Hide here). One pure function, so the
// generic Settings and the coding app's sheet never drift. Data only.

import type { KindName } from "@earendil-works/p4/v1";
import type { ThingListRow } from "./lists.ts";

/** A one-per-place kind at a place (see the file's head). */
export type OnePerPlaceState = {
	/** The one living here, if any: drawn editable (its part checks its tick). */
	readonly here: ThingListRow | undefined;
	/** The ones from above, not hidden here, in path order (Pi's first). */
	readonly above: readonly ThingListRow[];
	/** The ones from above hidden here, in path order: each with Show for a Hide holder. */
	readonly hiddenAbove: readonly ThingListRow[];
	/** None here and the kind in `makes`: Add one here. */
	readonly add: boolean;
	/** One here, not fixed, and Move held: Remove (it deletes it). */
	readonly remove: boolean;
	/** Hide held: Hide on one from above, Show on a hidden one. */
	readonly hide: boolean;
};

/**
 * The state of one-per-place kind `kind` at the place `rows` list (nearest last), for a reader offered `makes` there
 * and with the actions `may`.
 */
export function onePerPlaceStateOf(
	rows: readonly ThingListRow[],
	kind: KindName,
	makes: readonly KindName[],
	may: { readonly move: boolean; readonly hide: boolean },
): OnePerPlaceState {
	const own = rows.filter((row) => row.kind === kind);
	const here = own.find((row) => row.from === null);
	const above = own.filter((row) => row.from !== null);
	return {
		here,
		above: above.filter((row) => !row.hidden),
		hiddenAbove: above.filter((row) => row.hidden),
		add: here === undefined && makes.includes(kind),
		remove: here !== undefined && !here.fixed && may.move,
		hide: may.hide,
	};
}
