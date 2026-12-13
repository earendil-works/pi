// A team's workspaces as rows that move: each a drag source and a drop target (a drop takes the one move rule,
// `useMoveDrop`), and Move to opening the move's dialog (the phone's way, and a menu's).
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import type { ChildRow, WorkspaceId } from "@earendil-works/p4/v1";
import {
	MoveDialog,
	useMessages,
	useMoveDrop,
	useWorkspace,
	useWorkspaceDrag,
	type WorkspaceDrag,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";

/** The workspaces right below `team` (`path`: the ids from Pi to the team), each draggable onto another. */
export function TeamRows({ team, path }: { readonly team: WorkspaceId; readonly path: readonly WorkspaceId[] }) {
	const hold = useWorkspace(team, CHILDREN);
	const rows = hold.kind === "ready" ? hold.held.data.children.rows : NO_ROWS;
	const moves = useMoveDrop();
	const drag = useWorkspaceDrag((item, target) => moves.drop({ ...item, to: target.workspace, toName: target.name }));
	// Move to's dialog is the list's, not the row's: the row leaves when the move commits, and a step after it that
	// fails must still show its refusal.
	const [moving, setMoving] = useState<ChildRow | undefined>(undefined);
	return (
		<Stack gap="xSmall">
			{moves.view /* the dialog, or the notice of a move made at once */}
			{moves.error === undefined ? null : <Text role="alert">{moves.error}</Text>}
			{moving === undefined ? null : (
				<MoveDialog
					kind={moving.kind}
					moving="workspace"
					onClose={() => setMoving(undefined)}
					parent={team}
					workspace={moving.workspace}
				/>
			)}
			{rows.map((row) => (
				<TeamRow drag={drag} key={row.workspace} onMove={setMoving} path={path} row={row} team={team} />
			))}
		</Stack>
	);
}

/** What the list reads of the team: its children, whole and live. */
const CHILDREN = ["children"] as const;

/** No rows: while the team loads, or where it can't be read. */
const NO_ROWS: readonly ChildRow[] = [];

/** A row reads nothing of its workspace: Move is a grant, in `held.can`. */
const NO_READ = [] as const;

/** One row: Move there (its own hold) decides whether a workspace may be dropped on it. */
function TeamRow(props: {
	readonly team: WorkspaceId;
	readonly path: readonly WorkspaceId[];
	readonly row: ChildRow;
	readonly drag: WorkspaceDrag;
	readonly onMove: (row: ChildRow) => void;
}) {
	const { team, path, row, drag, onMove } = props;
	const here = useWorkspace(row.workspace, NO_READ);
	const move = here.kind === "ready" && here.held.can.move !== undefined;
	const { t } = useMessages(messages);
	return (
		<span
			{...drag.source({ parent: team, workspace: row.workspace, kind: row.kind, name: row.name })}
			{...drag.target({
				workspace: row.workspace,
				kind: row.kind,
				name: row.name,
				path: [...path, row.workspace],
				move,
			})}
		>
			{row.name}
			<Button onClick={() => onMove(row)}>{t("moveTo")}</Button>
		</span>
	);
}
