// The dialogs a rail row's menu opens (target §20, "The rail"), each a sheet that Back closes first.
// A refusal shows as the server words it, the sheet staying open.

import { AddThing, ConfirmSheet, ManageDialog, MoveDialog, useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import type { RailDialog } from "./rail-model.ts";
import { useNewSession } from "./start.tsx";

/** The dialog `dialog` (see the file's head) of a row; `onClose` once it ended. */
export function RailDialogView({
	dialog,
	onClose,
}: {
	readonly dialog: Exclude<RailDialog, { kind: "rename" }>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const newSession = useNewSession();
	switch (dialog.kind) {
		case "new":
			return (
				<AddThing instead={newSession} onAdded={onClose} onClose={onClose} opens workspace={dialog.workspace} />
			);
		case "remove":
			return (
				<ConfirmSheet
					act={t("removeHere")}
					data={{ "data-coding-confirm": "" }}
					onClose={onClose}
					onConfirm={dialog.remove}
					text={dialog.removing === "workspace" ? t("removeWorkspace") : t("removeThing")}
					title={t("removeTitle", dialog.name)}
				/>
			);
		case "share":
			return <ManageDialog onClose={onClose} thing={dialog.thing} workspace={dialog.workspace} />;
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
				<MoveDialog
					from={dialog.from}
					kind={dialog.thingKind}
					moving="thing"
					name={dialog.name}
					onClose={onClose}
					thing={dialog.thing}
				/>
			);
	}
}
