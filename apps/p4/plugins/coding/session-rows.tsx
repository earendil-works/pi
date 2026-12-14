// The coding plugin's look for session rows in the rail (its `CodingRailRows` entry, target §20): the session's status
// mark as the row's icon (`SessionMark` over the row's presence; an idle one the session's own icon) and its last
// activity as the row's line (`TimeAgo`: "2m", "1h", "3d", in the reader's language, kept current once a minute).

import { ChatBubbleIcon } from "@earendil-works/p4/v1/web";
import { markOf, reasonOf, SessionMark, TimeAgo } from "@earendil-works/p4/v1/web/sessions";
import type { RailRow } from "./contract.web.ts";
import styles from "./rail.module.css";

/**
 * A session row's icon: its status mark while it has one (unread, working, failed), else the session's own icon, so
 * every row's name starts at the same place; an inert row has none.
 */
export function SessionMarkIcon({ row }: { readonly row: RailRow }) {
	if (row.kind !== "workspace" || row.presence.kind !== "present") return null;
	const status = markOf(row.presence);
	return status === "idle" ? <ChatBubbleIcon /> : <SessionMark reason={reasonOf(row.presence)} status={status} />;
}

/** A session row's line: how long ago it was last active, current to the minute (none before any activity). */
export function SessionTime({ row }: { readonly row: RailRow }) {
	if (row.kind !== "workspace" || row.presence.kind !== "present") return null;
	return <TimeAgo at={row.presence.touchedAt} className={styles.from} data-coding-session-time="" />;
}
