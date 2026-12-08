// The dialogs a rail row's menu opens (target §20, "The rail"), each a sheet (`useDialog`: Back closes it first; a
// modal on a desktop, a drawer on a phone): New in a place (the add sheet, what it made opening in the app), Rename (on
// a desktop: the row's sheet with its name a field in place, `RowSheet`'s rename-only form; a phone's renames in the
// menu's own sheet), Remove (a confirm naming no counts), Share (`ManageDialog`'s Share of the workspace or
// the thing), Move (`MoveDialog`, a workspace or a thing). Each ends with the model's call; a refusal shows as the
// server words it, the sheet staying open.

import { AddThing, ManageDialog, MoveDialog, RowSheet, useMessages } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";
import { ConfirmDialog } from "./name-and-confirm.tsx";
import type { RowHead } from "./rail-menu.tsx";
import type { RailDialog } from "./rail-model.ts";
import { useNewSession } from "./start.tsx";

/** The dialog `dialog` (see the file's head) of a row with `head`; `onClose` once it ended. */
export function RailDialogView({
	dialog,
	head,
	onClose,
}: {
	readonly dialog: RailDialog;
	readonly head: RowHead;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const newSession = useNewSession();
	switch (dialog.kind) {
		case "new":
			return (
				<AddThing instead={newSession} onAdded={onClose} onClose={onClose} opens workspace={dialog.workspace} />
			);
		case "rename":
			return (
				<RowSheet
					data={{ "data-coding-rename": "" }}
					Icon={head.Icon}
					line={head.line}
					onClose={onClose}
					onRename={dialog.rename}
					rename="only"
					title={dialog.name}
				>
					{() => null}
				</RowSheet>
			);
		case "remove":
			return (
				<ConfirmDialog
					confirm={t("removeHere")}
					onClose={onClose}
					onConfirm={dialog.remove}
					title={t("remove")}
					text={
						dialog.row.kind === "workspace"
							? t("removeWorkspace", dialog.row.name)
							: t("removeThing", dialog.row.name)
					}
				/>
			);
		case "share":
			return <ManageDialog onClose={onClose} part="share" thing={dialog.thing} workspace={dialog.workspace} />;
		case "move-workspace":
			return (
				<MoveDialog
					kind={dialog.workspaceKind}
					moving="workspace"
					onClose={onClose}
					parent={dialog.parent}
					workspace={dialog.workspace}
				/>
			);
		case "move-thing":
			return (
				<MoveDialog from={dialog.from} moving="thing" name={dialog.name} onClose={onClose} thing={dialog.thing} />
			);
	}
}
