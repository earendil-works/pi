// The subagents' order and groups on the page (target §9 "Subagents"), every view's (the summary, the list): the
// running ones first, then by last activity, newest first; grouped by what their runs came to. Over a row of A's own
// subagents lists.

import { NO_TIME } from "@earendil-works/pi-roam/v1";
import type { ConversationInfo, SubagentRow } from "@earendil-works/pi-roam/v1/sessions";

/** `rows` (a subagents list's rows) in the page's order: running first, then the newest activity first. */
export function byWork(rows: readonly SubagentRow[]): readonly SubagentRow[] {
	return rows.toSorted((a, b) => {
		const busy = Number(b.run.kind === "busy") - Number(a.run.kind === "busy");
		return busy !== 0 ? busy : b.lastActivityAt - a.lastActivityAt;
	});
}

/**
 * Where a subagent's run puts it on the page: failed; running (busy, or idle before its worker first reported it:
 * starting); done (answered, or stopped).
 */
export type Group = "failed" | "running" | "done";

/** The group of a subagent's `row` (see `Group`). */
export function groupOf(row: ConversationInfo): Group {
	switch (row.run.kind) {
		case "failed":
			return "failed";
		case "busy":
			return "running";
		case "stopped":
			return "done";
		case "idle":
			return row.lastActivityAt === NO_TIME ? "running" : "done";
	}
}
