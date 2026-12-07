// Share's pure rules (target §14, §18): the order its rows show in (the owners first, then named parties by name,
// unnamed agents last), who stops coming in when a place goes Private (the rows from above but Admins', whose rows
// pass Private), and when a row's menu offers Use inherited. Data only, so the page and its tests read one rule.

import type { Rung, ShareRow } from "@earendil-works/p4/v1";
import { compareNames } from "@earendil-works/p4/v1/web";

/** Share's order: owners first, then named parties by name, unnamed agents last (each part by name). */
export function shareOrder(a: ShareRow, b: ShareRow): number {
	if (a.owner !== b.owner) return a.owner ? -1 : 1;
	if (a.unnamed !== b.unnamed) return a.unnamed ? 1 : -1;
	return compareNames(a, b);
}

/**
 * The parties a place's going Private stops (target §11): those whose deciding row is from above (`from` names a
 * workspace above) and isn't Admin's (an Admin row from above passes Private; an owner's is an Admin row at Pi).
 */
export function leavingOnPrivate(rows: readonly ShareRow[]): readonly ShareRow[] {
	return rows.filter((row) => row.from !== null && row.role !== "admin");
}

/**
 * What "Use inherited" brings back for `row` (target §18: "Use inherited (Editor from P)"): its rung from above and
 * where that row sits, offered only when its deciding row is here (or on the thing) and something comes from above;
 * `null`: not offered.
 */
export function inheritedChoice(row: ShareRow): ShareRow["inherited"] {
	return row.from === null ? row.inherited : null;
}

/** The page's word for each rung (`page-messages.ts`). */
export const RUNG_WORD = {
	viewer: "roleViewer",
	participant: "roleParticipant",
	editor: "roleEditor",
	admin: "roleAdmin",
} as const satisfies Record<Rung, string>;
