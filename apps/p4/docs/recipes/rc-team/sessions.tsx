// The sessions view on plain workspaces: the sessions right in one, newest first, a page at a time, each with its
// status mark, bold while unread for the reader.
import { Button, Stack } from "@earendil-works/elanor-react";
import type { SelectionRow } from "@earendil-works/p4/v1";
import {
	markOf,
	SessionMark,
	type SessionMarkProps,
	useAction,
	useComponent,
	useMessages,
	useSelection,
	useViewHost,
	type WorkspaceViewProps,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, memo, useMemo } from "react";
import { TeamSessions } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./sessions.module.css";

/** The sessions right in `workspace`, each with its marks: the list reads the read mark, it doesn't filter by it. */
export function Sessions({ workspace }: WorkspaceViewProps<undefined>) {
	const Mark = useComponent(SessionMark);
	const rows = useSelection(TeamSessions, { under: workspace });
	const host = useViewHost();
	const action = useAction();
	const { t } = useMessages(messages);
	const open = useMemo(() => (session: string) => host.openTarget({ kind: "workspace", workspace: session }), [host]);
	if (rows.kind !== "ready") return null;
	return (
		<Stack gap="xSmall">
			{rows.rows.map((row) => (
				<SessionRow key={row.id} row={row} Mark={Mark} open={open} />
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
	readonly open: (session: string) => void;
}) {
	return (
		<Button
			hierarchy="tertiary"
			className={markOf(row) === "unread" ? styles.unread : undefined}
			onClick={() => open(row.id)}
		>
			{Mark && <Mark row={row} />} {row.name}
		</Button>
	);
});
