// An `override` kind at a place, as Settings' Applies here, the coding app's settings sheet and "+ New" show it
// (target §8, §18): which one applies (the last row of the kind in the place's things list, nearest last, that the
// reader is let in on and that isn't hidden here, as `useThings` lists them: the one here, else the nearest shown from
// above; a row the reader only manages is no one in effect), which one from above a make here starts from (the one in
// effect from above only: a hidden one is never read for it, so a quiet place starts clean), the ones from above hidden
// here (Show brings one back; Hide on a shown one hides the kind from above here, things-decisions 235: none of it from
// above applies then, the one in effect is the one here or none), and what the reader may do: Override here (none here
// and the kind in `makes`), Use the one above again (one here, let in or only managed, not fixed, with Move: it
// deletes it), Show (with Hide); and what applies once the one here goes. One pure function, so the generic Settings,
// the coding app's sheet and "+ New" never drift. Settings' Things list shows the one in effect by this rule and, where
// the one living here isn't it (the reader only manages it, not let in on it), that one too, marked not in effect, so a
// Move or Hide holder can still manage it. Data only.

import type { KindName, ThingId } from "@earendil-works/p4/v1";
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
	/** One here, not fixed, and Move held: Use the one above again (it deletes the one here). */
	readonly useAbove: boolean;
	/** Hide held: Show on a hidden one from above (Hide on a shown one is the row's own sheet's). */
	readonly show: boolean;
	/** What applies once the one here goes: the nearest shown from above the reader is let in on, if any. */
	readonly after: ThingListRow | undefined;
};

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
	// What applies, as `useThings` lists it: a row the reader is let in on, not hidden here.
	const applies = (row: ThingListRow) => row.letIn && !row.hidden;
	const inEffect = own.findLast(applies);
	const mine = own.find((row) => row.from === null);
	const above = own.filter((row) => row.from !== null);
	return {
		inEffect,
		here: inEffect !== undefined && inEffect.from === null,
		overrides: inEffect === undefined || inEffect.from === null ? undefined : inEffect.thing,
		hiddenAbove: above.filter((row) => row.hidden),
		changeHere: mine === undefined && makes.includes(kind),
		mine,
		useAbove: mine !== undefined && !mine.fixed && may.move,
		show: may.hide,
		after: above.findLast(applies),
	};
}
