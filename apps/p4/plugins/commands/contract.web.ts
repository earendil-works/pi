// The commands plugin's page contract (`@earendil-works/p4/v1/web/commands`, target §21 "Commands and keys"): its own
// commands (the menu, `OpenMenu`; the key log, `LogKeys`: other plugins name them, `useCommandKeys(OpenMenu)`), what a
// page a handler answered (`{ page }`) draws its choices with (`CommandGroup`, `CommandItem`) and reads the query by
// (`useCommandMenuQuery`), and the menu's button for whoever places the chrome's items (`CommandMenuButton`).

import type { MessageData } from "@earendil-works/p4/v1";
import { type Command, type CommandResult, SearchIcon, StepsIcon } from "@earendil-works/p4/v1/web";
import { type ComponentType, type ReactNode, useContext } from "react";
import { messages } from "./messages.ts";
import { commandsWeb, MenuQuery } from "./own.web.ts";
import { commandsPlugin } from "./plugin.ts";

/**
 * Opens the command menu, and closes it when pressed again while it is open (handled at the page level, so it runs from
 * everywhere but an app keeping the reader in); `mod+shift+k` reaches it from a view that keeps its Ctrl chords off a
 * Mac (a terminal).
 */
export const OpenMenu: Command = {
	id: commandsPlugin.id("open"),
	title: messages.message("open"),
	icon: SearchIcon,
	keys: ["mod+k", { key: "mod+shift+k", inKeptViews: true }],
};

/** Switches logging every key press to the page's console on and off (handled at the page level). */
export const LogKeys: Command = {
	id: commandsPlugin.id("log-keys"),
	title: messages.message("logKeys"),
	icon: StepsIcon,
};

/** A titled group of a menu page's choices. */
export const CommandGroup = commandsWeb.component<{ readonly title: MessageData; readonly children: ReactNode }>(
	"command-group",
);

/**
 * One choice on a menu page: a pick closes the menu, gives the focus back to where it was and runs `onPick`; an answer
 * with `page` keeps the menu open on that page (Escape goes back up).
 */
export const CommandItem = commandsWeb.component<{
	readonly title: string;
	readonly hint?: string | undefined;
	readonly icon?: ComponentType | undefined;
	readonly onPick: () => CommandResult;
}>("command-item");

/**
 * The command menu's button, for whoever places the chrome's items: on a desktop the chrome among its title bar's end
 * items, which never fold into ⋯ (`ChromeMenu` too, for an app placing the chrome's items itself); on a phone the
 * chrome's frame as its first item in the bar (folding into ⋯ last), and an app placing the chrome's items itself where
 * it puts its navigation (the coding app at its drawer's head). `onPress` runs before the menu opens: a sheet holding
 * the button (a drawer) closes itself there, or the menu's sheet would stack above it and close with it.
 */
export const CommandMenuButton = commandsWeb.component<{ readonly onPress?: (() => void) | undefined }>("menu-button");

/** The query typed in the command menu: what a page it shows filters its choices by; `""` outside the menu. */
export function useCommandMenuQuery(): string {
	return useContext(MenuQuery);
}
