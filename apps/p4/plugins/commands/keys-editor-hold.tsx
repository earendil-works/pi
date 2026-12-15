// Where the keys editor opens (target §21, "Commands and keys"): a sheet of its own (`SheetFrame`'s `size: "wide"`; the
// full screen on a phone), drawn by a page hold of the commands plugin while a page slot asks for it, so it opens over
// any page: from the Keyboard shortcuts row of the person's settings, and from the command menu's "Change keys…"
// (`openKeysEditor` with the command's id, the editor showing that command alone; the menu closes first, as a sheet
// opened over the menu's would close with it). The sheet is its own history entry: Back closes it, the slot with it.

import { plugin, SheetFrame, slotOf, type useHost, useMessages, usePageSlot } from "@earendil-works/p4/v1/web";
import { useDialog } from "@earendil-works/p4/v1/web/kit";
import { KeysEditor } from "./keys-editor.tsx";
import { messages } from "./messages.ts";

/** What the editor is asked for: every command, or one command alone; none while it isn't asked for. */
type Asked = { readonly command: string | null };

/** The editor's request: set to open it, cleared when its sheet ends. */
const KeysEditorAsked = plugin("pi.commands").pageSlot<Asked | undefined>("keys-editor", { initial: undefined });

/**
 * Opens the keys editor over the page: for `command` alone (the menu's "Change keys…"), or for every command. Call it
 * once the menu closed.
 */
export function openKeysEditor(host: ReturnType<typeof useHost>, command?: string): void {
	slotOf(host, KeysEditorAsked).set({ command: command ?? null });
}

/** The page hold (`pageHold`) drawing the editor while it is asked for. */
export function KeysEditorHold() {
	const [asked, setAsked] = usePageSlot(KeysEditorAsked);
	if (asked === undefined) return null;
	// Keyed by the request: one for another command starts the editor over.
	return <KeysSheet asked={asked} key={asked.command ?? ""} onClose={() => setAsked(undefined)} />;
}

/** The editor's sheet: open from its mount, `onClose` once it ended. */
function KeysSheet({ asked, onClose }: { readonly asked: Asked; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const { sheet, open } = useDialog(onClose);
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} size="wide" title={t("editorTitle")}>
			<KeysEditor only={asked.command ?? undefined} />
		</SheetFrame>
	);
}
