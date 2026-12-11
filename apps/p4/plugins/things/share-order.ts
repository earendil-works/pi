// Share's pure rules (target §14, §18): the order its rows show in (the people here now first where that is known, then
// the owners, then by role, named parties by name and unnamed agents last), who stops coming in when a place goes
// Private (the World's answer on each row, `whenPrivate`), and when a row's menu offers Use inherited. Data only, so
// Share and its tests read one rule; `shareOrder` is exported through `/v1/web`.

import type { PersonId, ShareRow } from "@earendil-works/p4/v1";
import { compareNames } from "./fold.ts";
import { RUNGS } from "./rungs.ts";

/**
 * Share's order: owners first, then by role (Admin, Editor, Participant, Viewer), within a role named parties by name
 * and unnamed agents last.
 */
export function shareOrder(a: ShareRow, b: ShareRow): number {
	if (a.owner !== b.owner) return a.owner ? -1 : 1;
	const rank = RUNGS.indexOf(b.role) - RUNGS.indexOf(a.role);
	if (rank !== 0) return rank;
	if (a.unnamed !== b.unnamed) return a.unnamed ? 1 : -1;
	return compareNames(a, b);
}

/** Share's order with the people in `here` (who have the place open now) first, each part in `shareOrder`. */
export function hereFirst(here: ReadonlySet<PersonId>): (a: ShareRow, b: ShareRow) => number {
	return (a, b) => Number(isHere(b, here)) - Number(isHere(a, here)) || shareOrder(a, b);
}

/** Whether `row` is a person in `here`. */
export function isHere(row: ShareRow, here: ReadonlySet<PersonId>): boolean {
	return row.party.kind === "person" && here.has(row.party.person);
}

/** The parties a place's going Private stops: those the World says keep no role there then (`whenPrivate`). */
export function leavingOnPrivate(rows: readonly ShareRow[]): readonly ShareRow[] {
	return rows.filter((row) => row.whenPrivate === "none");
}

/**
 * What "Use inherited" brings back for `row` (target §18: "Use inherited (Editor from P)"): its rung from above and
 * where that row sits, offered only when the party has its own row on the target (the row `unsetRole` removes) and
 * something comes from above; `null`: not offered.
 */
export function inheritedChoice(row: ShareRow): ShareRow["inherited"] {
	return row.rowHere ? row.inherited : null;
}
