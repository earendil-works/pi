// What the commands plugin's own page code shares (target §21, "Commands and keys"): the query the command menu gives
// the page it shows (read through the contract's `useCommandMenuQuery`), its field's setters for that page
// (`useCommandMenuInput`, `useCommandMenuChip`), and the plugin's names on the page.

import { namedContext, plugin } from "@earendil-works/pi-roam/v1/web";
import { commandsPlugin } from "./plugin.ts";

/** The plugin's names on the page: its component tokens. */
export const commandsWeb = plugin("pi.commands");

/**
 * The query typed in the command menu, for the page it shows: one context per page, whichever copy asks. Frozen, as
 * `MenuInput`: plugins built with the contract read both by these names, so only optional fields join them.
 */
export const MenuQuery = namedContext<string>(commandsPlugin.id("menu-query"), "");

/** The command menu's field as the page it shows changes it: the query, and the page's own chips. */
export type MenuInputValue = {
	readonly setQuery: (query: string) => void;
	/** A chip's place among the page's own, taken once by each caller of `useCommandMenuChip` as it is first drawn. */
	readonly chipPlace: () => number;
	/** Shows a chip labelled `label` at `place`, removed by `remove`; the answer takes it away again. */
	readonly showChip: (place: number, label: string, remove: () => void) => () => void;
};

/**
 * The command menu's field for the page it shows: one context per page; `undefined` outside the menu (a named
 * context's fallback is data: the page keeps the first ask's for its life, so functions there would keep this plugin's
 * generation after every apply).
 */
export const MenuInput = namedContext<MenuInputValue | undefined>(commandsPlugin.id("menu-input"), undefined);
