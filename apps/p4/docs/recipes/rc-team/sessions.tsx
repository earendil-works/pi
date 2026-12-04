// The sessions view on plain workspaces: the sessions right in one, newest first, each with its status mark, bold
// while unread for the reader.
import { Button, Stack } from "@earendil-works/elanor-react";
import {
	markOf,
	SessionMark,
	useComponent,
	useSelection,
	useViewHost,
	type WorkspaceViewProps,
} from "@earendil-works/p4/v1/web";
import { TeamSessions } from "./contract.ts";
import styles from "./sessions.module.css";

/** The sessions right in `workspace`, each with its marks: the list reads the read mark, it doesn't filter by it. */
export function Sessions({ workspace }: WorkspaceViewProps<undefined>) {
	const Mark = useComponent(SessionMark);
	const rows = useSelection(TeamSessions, { under: workspace });
	const host = useViewHost();
	if (rows.kind !== "ready") return null;
	return (
		<Stack gap="xSmall">
			{rows.rows.map((row) => (
				<Button
					key={row.id}
					hierarchy="tertiary"
					className={markOf(row) === "unread" ? styles.unread : undefined}
					onClick={() => host.openTarget({ kind: "workspace", workspace: row.id })}
				>
					{Mark && <Mark row={row} />} {row.name}
				</Button>
			))}
		</Stack>
	);
}
