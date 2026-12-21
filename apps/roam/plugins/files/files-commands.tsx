// The files' command (target §21, "Commands and keys"): Browse files, the Files pane's side entry's command
// (`sidePart`'s `commands`), handled by a session view with a side area (`SessionCommands`) in its command scope, so it
// acts on the view around the focus: it opens the Files pane in that view's area where the view's conversation starts
// (`ConversationStart`: where it works, else the session's start), as a file chip opens its folder beside the
// conversation, focused (a person's open: the address and the DOM's focus, as a press there). While the start isn't
// known, or is a machine's home (a folder only the machine knows), the pane opens at its own start, which is the same
// place. No search of files or view of changes: the pane has neither yet, and finding a file is the composer's `@`.

import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { type Command, command, FolderIcon, useCommand } from "@earendil-works/pi-roam/v1/web";
import type { SideCommandsProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";
import { filesPlugin } from "./plugin.ts";
import type { FilesView } from "./spot.ts";
import { ConversationStart, type FilesStart } from "./start.tsx";

/** Browse files: the Files pane where the conversation starts. */
export const BrowseFiles: Command = {
	id: filesPlugin.id("browse"),
	title: messages.message("browseFiles"),
	icon: FolderIcon,
};

/** Declares the files' command from the files plugin's web facet. */
export function filesCommands(self: FacetSelf): void {
	command(self, BrowseFiles);
}

/** The Files pane's side entry's commands: Browse files' handler (see the file's head). */
export function FilesCommands({ session, conversation, open }: SideCommandsProps<FilesView | undefined>) {
	return (
		<ConversationStart conversation={conversation} session={session}>
			{(start) => <BrowseHandler conversation={conversation} open={open} start={start} />}
		</ConversationStart>
	);
}

/** Browse files' handler over the start known now. */
function BrowseHandler({
	conversation,
	start,
	open,
}: {
	readonly conversation: ConversationKey;
	readonly start: FilesStart;
	readonly open: SideCommandsProps<FilesView | undefined>["open"];
}) {
	useCommand(BrowseFiles, () =>
		open(
			start.kind === "at" && start.folder !== undefined
				? { conversation, spot: { machine: start.machine, path: start.folder } }
				: { conversation },
		),
	);
	return null;
}
