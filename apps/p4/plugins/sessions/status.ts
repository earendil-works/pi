// A session row's status (target §20, "Sessions in lists"): the one rule every sidebar draws, `markOf`, over any row's
// facts, summary and marks (a Selection's row as it is, a level's child by its presence when present), and a failed
// row's reason (`reasonOf`). Plain data, no page code: the page contract (`/v1/web/sessions`) exports both beside the
// status mark's component token, which draws what they answer.

import type { SelectionRow } from "@earendil-works/p4/v1";
import { ReadAt } from "./contract.ts";

/**
 * What a row's status is read from: its facts and summary and the marks its viewer has on it. A `SelectionRow` is one;
 * a level's `ChildRow` gives its `presence` when it is present.
 */
export type RowStatus = Pick<SelectionRow, "attention" | "summary" | "marks">;

/** A session row's status mark, in priority order (`markOf`). */
export type SessionStatus = "failed" | "working" | "unread" | "idle";

/**
 * Row `row`'s status, in this priority: `failed` (its attention), `working` (its attention: a run under way shows as
 * working whatever was answered before it), `unread` (the viewer's read mark is before the summary's `answeredAt`, the
 * time of the newest final answer), else `idle`. A row with no read mark stored is never unread: a row's marks hold
 * only stored values, and no mark at its fallback is stored.
 */
export function markOf(row: RowStatus): SessionStatus {
	if (row.attention === "failed") return "failed";
	if (row.attention === "working") return "working";
	// The marks and the summary are open maps: each value's type is told by `typeof`.
	const read = row.marks[ReadAt.name];
	const answered = row.summary?.answeredAt;
	return typeof read === "number" && typeof answered === "number" && read < answered ? "unread" : "idle";
}

/**
 * Row `row`'s failure reason as its summary gives it (a short code or line the worker wrote, never a failure's detail):
 * what a failed mark names; `undefined` for none.
 */
export function reasonOf(row: RowStatus): string | undefined {
	// The summary is an open map: its reason's type is told by `typeof`.
	const reason = row.summary?.reason;
	return typeof reason === "string" ? reason : undefined;
}
