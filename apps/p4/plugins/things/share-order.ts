// Share's pure rules (target §14, §18): the order its rows show in (the owners first, then named parties by name,
// unnamed agents last), who stops coming in when a place goes Private (the World's answer on each row, `whenPrivate`),
// and when a row's menu offers Use inherited. Data only, so Share, Super Admin's People fold and their tests read one
// rule; `shareOrder` is exported through `/v1/web`.

import type { ShareRow } from "@earendil-works/p4/v1";
import { compareNames } from "./fold.ts";

/** Share's order: owners first, then named parties by name, unnamed agents last (each part by name). */
export function shareOrder(a: ShareRow, b: ShareRow): number {
	if (a.owner !== b.owner) return a.owner ? -1 : 1;
	if (a.unnamed !== b.unnamed) return a.unnamed ? 1 : -1;
	return compareNames(a, b);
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
