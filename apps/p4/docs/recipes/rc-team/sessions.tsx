// The sessions view on Pi: the sessions right in it, newest first, a page at a time, each with its
// status mark, bold while unread for the reader.
import { Button, Stack } from "@earendil-works/elanor-react";
import type { SelectionRow, WorkspaceId } from "@earendil-works/p4/v1";
import {
	useAction,
	useComponent,
	useMessages,
	useSelection,
	useViewHost,
	type WorkspaceViewProps,
} from "@earendil-works/p4/v1/web";
import { markOf, SessionMark, type SessionMarkProps } from "@earendil-works/p4/v1/web/sessions";
import { type ComponentType, memo, useMemo } from "react";
import { TeamSessions } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./sessions.module.css";

/** The sessions right in `workspace`, each with its marks: the list reads the read mark, it doesn't filter by it. */
export function Sessions({ workspace }: WorkspaceViewProps<undefined>) {
	const Mark = useComponent(SessionMark);
	const rows = useSelection(TeamSessions, { workspace });
	const host = useViewHost();
	const action = useAction();
	const { t } = useMessages(messages);
	const open = useMemo(
		() => (session: WorkspaceId) => host.openTarget({ kind: "workspace", workspace: session }),
		[host],
	);
	if (rows.kind !== "ready") return null;
	return (
		<Stack gap="xSmall">
			{rows.rows.map((row) => (
				<SessionRow key={row.row} row={row} Mark={Mark} open={open} />
			))}
			{rows.moreAfter && (
				<Button hierarchy="tertiary" pending={action.pending} onClick={() => action.run((ctx) => rows.more(ctx))}>
					{t("more")}
				</Button>
			)}
		</Stack>
	);
}

/** One session: its mark and name, bold while unread. */
const SessionRow = memo(function SessionRow({
	row,
	Mark,
	open,
}: {
	readonly row: SelectionRow;
	readonly Mark: ComponentType<SessionMarkProps> | undefined;
	readonly open: (session: WorkspaceId) => void;
}) {
	return (
		<Button
			hierarchy="tertiary"
			className={markOf(row) === "unread" ? styles.unread : undefined}
			// The Selection's one kind is the session workspace kind: every row is keyed by a workspace's id.
			onClick={() => open(row.row as WorkspaceId)}
		>
			{Mark && <Mark row={row} />} {row.name}
		</Button>
	);
});
