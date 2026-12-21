// An `override` kind at a place (target §8, §18): pure functions, so Settings, the coding app's rail and "+ New" never
// drift.
// The one in effect is the last row of the kind in the place's things list (nearest last) that the reader is let in on
// and that isn't hidden here; a row the reader only manages is no one in effect. A make here starts only from the one
// in effect from above: a hidden one is never read for it, so a quiet place starts clean. Hide on a shown one hides the
// kind from above here (things-decisions 235): none of it from above applies then. Settings also shows the one living
// here where it isn't in effect (the reader only manages it), marked so, so a Move or Hide holder can still manage it.

import type { KindName, ThingId } from "@earendil-works/pi-roam/v1";
import type { ThingListRow } from "./lists.ts";

/** An override kind at a place (see the file's head). */
export type OverrideState = {
	/** The one that applies: the last row of the kind the reader is let in on, not hidden here. */
	readonly inEffect: ThingListRow | undefined;
	/** Whether `inEffect` lives here (drawn editable; its part checks its tick). */
	readonly here: boolean;
	/**
	 * What a make here starts from: the one from above in effect; none with one in effect here, or with every one above
	 * hidden here (a quiet place's Make one here starts from the kind's defaults).
	 */
	readonly overrides: ThingId | undefined;
	/** The ones from above hidden here, nearest last. */
	readonly hiddenAbove: readonly ThingListRow[];
	/** None here and the kind in `makes`: Override here (or, with none in effect, Make one here). */
	readonly changeHere: boolean;
	/** The one living here, if any (let in or managed): what Use the one above again removes. */
	readonly mine: ThingListRow | undefined;
	/**
	 * One here, not fixed, Move held, and its kind's `placeAtLeast` reached here (its row's `places`): Use the one above
	 * again (it deletes the one here).
	 */
	readonly useAbove: boolean;
	/**
	 * Hide held, and the kind's `placeAtLeast` reached here (its rows' `places`): Show on a hidden one from above (Hide on
	 * a shown one is the row's own sheet's).
	 */
	readonly show: boolean;
	/** What applies once the one here goes: the nearest shown from above the reader is let in on, if any. */
	readonly after: ThingListRow | undefined;
};

/** What applies, as `useThings` lists it: a row the reader is let in on, not hidden here. */
const applies = (row: ThingListRow) => row.letIn && !row.hidden;

/**
 * The state of override kind `kind` at the place `rows` list (nearest last), for a reader offered `makes` there and
 * with the actions `may`.
 */
export function overrideStateOf(
	rows: readonly ThingListRow[],
	kind: KindName,
	makes: readonly KindName[],
	may: { readonly move: boolean; readonly hide: boolean },
): OverrideState {
	const own = rows.filter((row) => row.kind === kind);
	const inEffect = inEffectOf(own, kind);
	const mine = own.find((row) => row.from === null);
	const above = own.filter((row) => row.from !== null);
	return {
		inEffect,
		here: inEffect !== undefined && inEffect.from === null,
		overrides: inEffect === undefined || inEffect.from === null ? undefined : inEffect.thing,
		hiddenAbove: above.filter((row) => row.hidden),
		changeHere: mine === undefined && makes.includes(kind),
		mine,
		useAbove: mine !== undefined && !mine.fixed && may.move && mine.places,
		// `places` is the kind's at the place, the same on every row of it listed there: any one row's (none listed: no
		// Show to offer anyway).
		show: may.hide && (own[0]?.places ?? true),
		after: above.findLast(applies),
	};
}

/**
 * The row of override kind `kind` in effect at the place `rows` list (nearest last): the last one of the kind the
 * reader is let in on and that isn't hidden here; none where no such row is listed. `overrideStateOf`'s `inEffect`, for
 * a reader that asks nothing else (which ones a list shows).
 */
export function inEffectOf<R extends ThingListRow>(rows: readonly R[], kind: KindName): R | undefined {
	return rows.findLast((row) => row.kind === kind && applies(row));
}
