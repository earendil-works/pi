// The sessions view on Pi: the sessions right in it, newest first, a page at a time, each a link to it with its
// status mark, bold while unread for the reader.
import { Button, ButtonLink, Stack } from "@earendil-works/elanor-react";
import type { SelectionRow, WorkspaceId } from "@earendil-works/p4/v1";
import { useAction, useLinks, useMessages, useSelection, type WorkspaceViewProps } from "@earendil-works/p4/v1/web";
import { markOf, SessionMark } from "@earendil-works/p4/v1/web/sessions";
import { memo } from "react";
import { TeamSessions } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./sessions.module.css";

/** The sessions right in `workspace`, each with its marks: the list reads the read mark, it doesn't filter by it. */
export function Sessions({ workspace }: WorkspaceViewProps<undefined>) {
	const rows = useSelection(TeamSessions, { workspace });
	const links = useLinks();
	const action = useAction();
	const { t } = useMessages(messages);
	if (rows.kind !== "ready") return null;
	return (
		<Stack gap="xSmall">
			{rows.rows.map((row) => (
				// The Selection's one kind is the session workspace kind: every row is keyed by a workspace's id.
				<SessionRow
					key={row.row}
					row={row}
					href={links.href({ kind: "workspace", workspace: row.row as WorkspaceId })}
				/>
			))}
			{rows.moreAfter && (
				<Button hierarchy="tertiary" pending={action.pending} onClick={() => action.run((ctx) => rows.more(ctx))}>
					{t("more")}
				</Button>
			)}
		</Stack>
	);
}

/** One session: a link to it, its mark and name, bold while unread. */
const SessionRow = memo(function SessionRow({ row, href }: { readonly row: SelectionRow; readonly href: string }) {
	return (
		<ButtonLink hierarchy="tertiary" className={markOf(row) === "unread" ? styles.unread : undefined} href={href}>
			<SessionMark row={row} /> {row.name}
		</ButtonLink>
	);
});
