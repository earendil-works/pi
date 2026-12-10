// The coding plugin's look for session rows in the rail (its `CodingRailRows` entry, target §20): the session's status
// mark as the row's icon (`SessionMark` over the row's presence; an idle one the session's own icon) and its last
// activity as the row's line (`TimeAgo`: "2m", "1h", "3d", in the reader's language, kept current once a minute). The mark's
// implementation is taken once for the rail (`SessionMarks`, provided by the frame), never once per row.

import { ChatBubbleIcon } from "@earendil-works/p4/v1/web";
import { markOf, type SessionMarkProps, TimeAgo } from "@earendil-works/p4/v1/web/sessions";
import { type ComponentType, createContext, useContext } from "react";
import type { RailRow } from "./contract.web.ts";
import styles from "./rail.module.css";

/** `SessionMark`'s implementation, taken once by the app's frame (`useComponent`). */
export const SessionMarks = createContext<ComponentType<SessionMarkProps> | undefined>(undefined);

/**
 * A session row's icon: its status mark while it has one (unread, working, failed), else the session's own icon, so
 * every row's name starts at the same place; an inert row has none.
 */
export function SessionMarkIcon({ row }: { readonly row: RailRow }) {
	const Mark = useContext(SessionMarks);
	if (row.kind !== "workspace" || row.presence.kind !== "present") return null;
	if (Mark === undefined || markOf(row.presence) === "idle") return <ChatBubbleIcon />;
	return <Mark row={row.presence} />;
}

/** A session row's line: how long ago it was last active, current to the minute (none before any activity). */
export function SessionTime({ row }: { readonly row: RailRow }) {
	if (row.kind !== "workspace" || row.presence.kind !== "present") return null;
	return <TimeAgo at={row.presence.touchedAt} className={styles.from} data-coding-session-time="" />;
}
