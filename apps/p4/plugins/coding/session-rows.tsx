// The coding plugin's look for session rows in the rail (its `CodingRailRows` entry, target §20).

import { markOf, reasonOf, TimeAgo } from "@earendil-works/p4/v1/web/sessions";
import type { RailRow } from "./contract.web.ts";
import { SessionStatusMark } from "./session-status.tsx";

/**
 * A session row's mark, at its end: its status mark while it has one (unread, working, failed); none for an idle row
 * (so only a mark stands out) and an inert one.
 */
export function SessionRowMark({ row }: { readonly row: RailRow }) {
	if (row.kind !== "workspace" || row.presence.kind !== "present") return null;
	const status = markOf(row.presence);
	return status === "idle" ? null : <SessionStatusMark reason={reasonOf(row.presence)} status={status} />;
}

/** A session row's line: how long ago it was last active, current to the minute (none before any activity). */
export function SessionTime({ row }: { readonly row: RailRow }) {
	if (row.kind !== "workspace" || row.presence.kind !== "present") return null;
	return <TimeAgo at={row.presence.touchedAt} data-coding-session-time="" />;
}
