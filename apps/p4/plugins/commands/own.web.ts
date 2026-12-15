// What the commands plugin's own page code shares (target §21, "Commands and keys"): the query the command menu gives
// the page it shows (read through the contract's `useCommandMenuQuery`), and the plugin's names on the page.

import { namedContext, plugin } from "@earendil-works/p4/v1/web";
import { commandsPlugin } from "./plugin.ts";

/** The plugin's names on the page: its component tokens. */
export const commandsWeb = plugin("pi.commands");

/** The query typed in the command menu, for the page it shows: one context per page, whichever copy asks. */
export const MenuQuery = namedContext<string>(commandsPlugin.id("menu-query"), "");
