// The dialogs a rail row's menu opens (target §20, "The rail"), each a sheet (`useDialog`: Back closes it first; a
// modal on a desktop, a drawer on a phone, `SheetFrame`): New in a place (the add sheet, what it made opening in the
// app), Rename (a name, Save), Remove (a confirm naming no counts), Share (`ManageDialog`'s Share of the workspace or
// the thing), Move (`MoveDialog`, a workspace or a thing). Each ends with the model's call; a refusal shows as the
// server words it, the sheet staying open.

import { AddThing, ManageDialog, MoveDialog, useMessages } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";
import { ConfirmDialog, NameDialog } from "./name-and-confirm.tsx";
import type { RailDialog } from "./rail-model.ts";
import { useNewSession } from "./start.tsx";

/** The dialog `dialog` (see the file's head); `onClose` once it ended. */
export function RailDialogView({ dialog, onClose }: { readonly dialog: RailDialog; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const newSession = useNewSession();
	switch (dialog.kind) {
		case "new":
			return (
				<AddThing instead={newSession} onAdded={onClose} onClose={onClose} opens workspace={dialog.workspace} />
			);
		case "rename":
			return <NameDialog initial={dialog.name} onClose={onClose} onSave={dialog.rename} />;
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
