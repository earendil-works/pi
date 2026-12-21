// Share's pure rules (target §14, §18): the order its rows show in (the people here now first where that is known, then
// the owners, then by role, named parties by name and unnamed agents last). Data only, so Share and its tests read one
// rule; `shareOrder` is exported through `/v1/web`. Who Private would stop and what Use inherited brings back are the
// World's answers (`PrivatePreview`, `PartyInherited`).

import type { PersonId, ShareRow } from "@earendil-works/pi-roam/v1";
import { compareNames, RUNGS } from "@earendil-works/pi-roam/v1";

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
