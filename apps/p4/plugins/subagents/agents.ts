// The subagents' order on the page (target §9 "Subagents"), every view's (the bar's pills, the list): the running ones
// first, then by last activity, newest first, over a row of A's own subagents lists.

import type { SubagentRow } from "@earendil-works/p4/v1/sessions";

/** `rows` (a subagents list's rows) in the page's order: running first, then the newest activity first. */
export function byWork(rows: readonly SubagentRow[]): readonly SubagentRow[] {
	return rows.toSorted((a, b) => {
		const busy = Number(b.run.kind === "busy") - Number(a.run.kind === "busy");
		return busy !== 0 ? busy : b.lastActivityAt - a.lastActivityAt;
	});
}
