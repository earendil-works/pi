// The coding plugin's look for session rows in the rail (its `CodingRailRows` entry, target §20).

import { messages as sessionsMessages } from "@earendil-works/p4/v1/sessions";
import { useMessages } from "@earendil-works/p4/v1/web";
import { markOf, reasonOf, TimeAgo } from "@earendil-works/p4/v1/web/sessions";
import type { RailRow } from "./contract.web.ts";
import { SessionStatusMark } from "./session-status.tsx";

/**
 * A session row's mark, at its end in its time's place: its status mark while it has one (unread, working, failed);
 * none for an idle row (its time shows) and an inert one.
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

/**
 * A failed row's failure in its mark's words ("Failed: <reason>"), for its menu's note and its link's description: on a
 * desktop ⋯ takes the mark's place while the row is hovered, so the mark's tooltip is out of a pointer's reach there.
 * `null` for a row that didn't fail.
 */
export function useFailure(row: RailRow): string | null {
	const { t } = useMessages(sessionsMessages);
	if (row.kind !== "workspace" || row.presence.kind !== "present" || markOf(row.presence) !== "failed") return null;
	const reason = reasonOf(row.presence);
	return reason === undefined ? t("markFailed") : t("markFailedWhy", reason);
}
