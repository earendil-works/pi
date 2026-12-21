// The terminals' commands (target §21, "Commands and keys"), each a constant registered by the web facet
// (`terminalsCommands`). Open terminal and New terminal are the Terminals pane's side entry's commands, handled in a
// session view with a side area (`side-commands.tsx`). Paste into terminal, handled where its terminal is drawn, reads
// the clipboard and sends it to the shown terminal's program as typed (bracketed when it asked), as the key row's Paste
// does: from Cmd+K, or a key a person adds. No default key: Cmd+V on a Mac and Ctrl+Shift+V elsewhere already paste
// through the browser's own paste, and a `mod+v` default would take Ctrl+V from the program off a Mac (the terminal
// keeps its control keys from the page, not from its own commands). No Copy: a terminal copies the page's selection of its output, which the
// browser's copy (Cmd+C, Ctrl+Shift+C, its menu) already does through the terminal's copy event; a command would need
// the focus inside the terminal while its output is selected, and a press that selects output takes the focus out of
// its field. No Clear: the screen is the program's, kept by the server, and a page-side clear would come back with the
// next attach.

import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import { AddIcon, type Command, command, TerminalIcon } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { terminalsPlugin } from "./plugin.ts";

/** Paste into terminal: the clipboard's text to the shown terminal's program. */
export const PasteInTerminal: Command = {
	id: terminalsPlugin.id("paste"),
	title: messages.message("pasteCommand"),
};

/** Open terminal: the Terminals pane in the session view around the focus. */
export const OpenTerminal: Command = {
	id: terminalsPlugin.id("open"),
	title: messages.message("openTerminal"),
	icon: TerminalIcon,
};

/**
 * New terminal: one where the session works, shown. Cmd+Shift+T (Ctrl+Shift+T off a Mac), as target §21's traces have
 * it: a browser's own reopen of a closed tab gives way where a session view handles it, and goes on everywhere else.
 */
export const NewTerminal: Command = {
	id: terminalsPlugin.id("new"),
	title: messages.message("newTerminal"),
	icon: AddIcon,
	keys: ["mod+shift+t"],
};

/** Registers the terminals' commands on the page. */
export function terminalsCommands(self: FacetSelf): void {
	command(self, PasteInTerminal);
	command(self, OpenTerminal);
	command(self, NewTerminal);
}
