// The sessions plugin's page contract (target §20, "Sessions in lists"; `/v1/web` re-exports it): a session row's
// status mark, the one rule every sidebar draws (`markOf`), and its component's token (`SessionMark`; its component is
// the web facet's, `session-mark.tsx`, so a live apply changes it on every open page). Both are page functions over the
// generic row, no data hook: a Selection's row as it is, a level's child by its presence when present.

import type { SelectionRow } from "@earendil-works/p4/v1";
import { defineComponent } from "@earendil-works/p4/v1/web";
import { ReadAt } from "./contract.ts";

/**
 * What a row's status is read from: its facts and summary and the marks its viewer has on it. A `SelectionRow` is one;
 * a level's `ChildRow` gives its `presence` when it is present.
 */
export type RowStatus = Pick<SelectionRow, "attention" | "summary" | "marks">;

/** A session row's status mark, in priority order (`markOf`). */
export type SessionStatus = "failed" | "unread" | "working" | "idle";

/**
 * Row `row`'s status, in this priority: `failed` (its attention), `unread` (the viewer's read mark is before the
 * summary's `answeredAt`), `working` (its attention), else `idle`. A row with no read mark stored is never unread: a
 * row's marks hold only stored values, and no mark at its fallback is stored.
 */
export function markOf(row: RowStatus): SessionStatus {
	if (row.attention === "failed") return "failed";
	// The marks and the summary are open maps: each value's type is told by `typeof`.
	const read = row.marks[ReadAt.name];
	const answered = row.summary?.answeredAt;
	if (typeof read === "number" && typeof answered === "number" && read < answered) return "unread";
	return row.attention === "working" ? "working" : "idle";
}

/** What `SessionMark` takes: the row (see `RowStatus`). */
export type SessionMarkProps = { readonly row: RowStatus };

/**
 * A session row's status mark (`session-mark.tsx`): `markOf`'s answer drawn, a failed one with the summary's reason as
 * its tooltip, its accessible name the status; nothing for an idle one.
 */
export const SessionMark = defineComponent<SessionMarkProps>("sessions.session-mark");
