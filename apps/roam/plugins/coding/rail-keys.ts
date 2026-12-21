// The rail's row keys as commands (target §21, "Commands and keys"): Open row menu is the person's to change in the
// keys editor, but a row listens for it itself (`useKeyMatch`, in its line's `onKeyDown`, rail-menu.tsx), as the menu
// it opens is the focused row's. No handler is mounted for it (`useCommand`): a press away from a row opens nothing,
// and Cmd+K doesn't list it. Its keys are the platforms' own for a context menu, which Chromium on macOS turns into no
// `contextmenu` event. Registered by the web facet (`railKeys`).

import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import { type Command, command } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { codingPlugin } from "./plugin.ts";

/** Open row menu: the focused rail row's menu, from its keyboard. */
export const OpenRowMenu: Command = {
	id: codingPlugin.id("open-row-menu"),
	title: messages.message("openRowMenu"),
	keys: ["shift+f10", "[ContextMenu]"],
};

/** Registers the rail's row keys on the page. */
export function railKeys(self: FacetSelf): void {
	command(self, OpenRowMenu);
}
