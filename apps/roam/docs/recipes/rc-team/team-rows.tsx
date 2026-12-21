// A team's workspaces as rows that move: each row's Move to opens the move's dialog, on a desktop and a phone alike,
// offered only where the reader has Move on the team (a move is the parent's method).
import { Button, Stack } from "@earendil-works/elanor-react";
import type { ChildRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, MoveDialog, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import { Unavailable } from "./unavailable.tsx";

/** The workspaces right below `team`, each with its Move to. */
export function TeamRows({ team }: { readonly team: WorkspaceId }) {
	const hold = useWorkspace(team, CHILDREN);
	const { t } = useMessages(messages);
	// Move to's dialog is the list's, not the row's: the row leaves when the move commits, and a step after it that
	// fails must still show its refusal.
	const [moving, setMoving] = useState<ChildRow | undefined>(undefined);
	switch (hold.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <Unavailable why={hold.why} />;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "ready":
			return (
				<Stack gap="xSmall">
					{moving === undefined ? null : (
						<MoveDialog
							kind={moving.kind}
							moving="workspace"
							onClose={() => setMoving(undefined)}
							parent={team}
							workspace={moving.workspace}
						/>
					)}
					{hold.held.data.children.rows.map((row) => (
						<span key={row.workspace}>
							{row.name}
							{hold.held.can.move === undefined ? null : (
								<Button onClick={() => setMoving(row)}>{t("moveTo")}</Button>
							)}
						</span>
					))}
				</Stack>
			);
	}
}

/** What the list reads of the team: its children, whole and live. */
const CHILDREN = ["children"] as const;
