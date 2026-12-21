// The menu's Move to project… (target §21, "Commands and keys"; §8, "Moving a workspace"), handled by the session's
// commands (`session-commands.tsx`) for a session whose place lets the reader move it: it opens the move dialog
// (`MoveDialog`, as a rail row's Move to… does), whose picker walks the destinations level by level and shows what the
// move would take and the kinds' options before Move. This plugin's page hold (`MoveDialogHold`) draws the dialog from
// a page slot the handler sets: a pick in the command menu closes the menu before it runs the handler, so the dialog's
// sheet opens after the menu's closed and never closes with it, and a view that goes with the move (the session's own,
// the address changing) takes no dialog with it.

import type { KindName, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MoveDialog, plugin, slotOf, useHost, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useCallback } from "react";

/** What is moved: the session, its place and kind. */
export type MovedSession = { readonly workspace: WorkspaceId; readonly parent: WorkspaceId; readonly kind: KindName };

/** The move the dialog is open for: none while no dialog is asked for. */
const MovingSlot = plugin("pi.sessions").pageSlot<MovedSession | undefined>("moving", { initial: undefined });

/** What opens the move dialog for a session on this page, one function for the page's life. */
export function useMoveDialog(): (moved: MovedSession) => void {
	const host = useHost();
	return useCallback(
		(moved) => {
			slotOf(host, MovingSlot).set({ workspace: moved.workspace, parent: moved.parent, kind: moved.kind });
		},
		[host],
	);
}

/** The move dialog a handler asked for, for the page's life (a page hold of the web facet). */
export function MoveDialogHold() {
	const [moving, setMoving] = usePageSlot(MovingSlot);
	if (moving === undefined) return null;
	return (
		<MoveDialog
			kind={moving.kind}
			moving="workspace"
			onClose={() => setMoving(undefined)}
			parent={moving.parent}
			workspace={moving.workspace}
		/>
	);
}
