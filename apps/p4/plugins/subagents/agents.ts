// A session's subagents on the page (target §9 "Subagents"): its agent thing A's own lists of them (`subagents`, the
// archived ones `archivedSubagents`), held once per page with each reader's read set, so the main conversation's
// activity changes none of them. Their order (running first, then by last activity) is every view's. Nothing here wakes
// the session's worker.

import type { SubagentRow } from "@earendil-works/p4/v1/sessions";

/** `rows` (a subagents list's rows) in the page's order: running first, then the newest activity first. */
export function byWork(rows: readonly SubagentRow[]): readonly SubagentRow[] {
	return rows.toSorted((a, b) => {
		const busy = Number(b.run.kind === "busy") - Number(a.run.kind === "busy");
		return busy !== 0 ? busy : b.lastActivityAt - a.lastActivityAt;
	});
}
