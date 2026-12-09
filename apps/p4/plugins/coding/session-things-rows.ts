// Which of a session's things Things · N lists (`session-things.tsx`): those living in the session that are no fixed
// part of it, whatever their kind (its own agent thing among those, a fixed part another workspace kind names).
// Settings' Here lists a place's fixed things too: its own code path, never this one. A file of its own so a Node test
// reads the rule (`session-things-rows.test.ts`): Node runs no `.tsx`.

import type { ManagedRow } from "@earendil-works/p4/v1";

/** The rows of a session's management listing Things · N lists: living there, not fixed. */
export function sessionThingRows(rows: readonly ManagedRow[]): readonly ManagedRow[] {
	return rows.filter((row) => row.from === null && !row.fixed);
}
