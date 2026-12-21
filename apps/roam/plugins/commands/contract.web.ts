// The commands plugin's page contract (`@earendil-works/pi-roam/v1/web/commands`, target §21 "Commands and keys"): its own
// commands (the menu, `OpenMenu`; the key log, `LogKeys`: other plugins name them, `useCommandKeys(OpenMenu)`), what a
// page a handler answered (`{ page }`) draws its choices with (`CommandGroup`, `CommandItem`), reads and sets the query
// by (`useCommandMenuQuery`, `useCommandMenuInput`) and shows a chip of its own in the field with
// (`useCommandMenuChip`), how a control elsewhere opens the menu on a page (`useOpenCommandMenu`, through
// `CommandMenuOpener`), and the menu's button for whoever places it (`CommandMenuButton`).

import type { EpochMs, MessageData } from "@earendil-works/pi-roam/v1";
import { type Command, type CommandResult, SearchIcon, StepsIcon, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, type ReactNode, useContext, useLayoutEffect, useRef, useState } from "react";
import { messages } from "./messages.ts";
import { commandsWeb, MenuInput, type MenuInputValue, MenuQuery } from "./own.web.ts";
import { commandsPlugin } from "./plugin.ts";

/**
 * Opens the command menu, and closes it when pressed again while it is open (handled at the page level, so it runs from
 * everywhere but an app keeping the reader in); off a Mac also `mod+shift+k`, which reaches it from a terminal, where
 * Ctrl+K is the program's.
 */
export const OpenMenu: Command = {
	id: commandsPlugin.id("open"),
	title: messages.message("open"),
	icon: SearchIcon,
	keys: ["mod+k", { key: "mod+shift+k", platform: "other" }],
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
 * One choice on a menu page. `onPick`: a pick (a press, Enter) closes the menu, gives the focus back to where it was
 * and runs it; an answer with `page` opens the menu again on that page (Backspace in the empty field goes back up).
 * `onContinue`: the choice goes on within the page (a folder's subfolders, another machine): Tab on it runs it, and so
 * does a pick of a choice without `onPick`; the menu stays open. A `disabled` choice does neither.
 */
export const CommandItem = commandsWeb.component<CommandItemProps>("command-item");

/** The result's primary text, with an optional time on the right. */
export type CommandResultContentProps = {
	readonly icon: ReactNode;
	readonly children: ReactNode;
	readonly timestamp?: EpochMs;
};

/** Inside a SearchDialog.Result, align the icon with the first line of the result's text. */
export const CommandResultContent = commandsWeb.component<CommandResultContentProps>("command-result-content");

/** What a choice on a menu page does (see `CommandItem`): a pick, a continue, or both. */
export type CommandItemProps = {
	readonly disabled?: boolean | undefined;
	readonly title: string;
	readonly hint?: string | undefined;
	readonly icon?: ComponentType | undefined;
} & (
	| { readonly onPick: () => CommandResult; readonly onContinue?: (() => void) | undefined }
	| { readonly onPick?: undefined; readonly onContinue: () => void }
);

/**
 * The command menu's button for an app's navigation. Children supply a label beside the search icon.
 * Without children it renders an icon button. A drawer closes itself in `onPress` before the menu opens
 * so the menu's sheet stays open when the drawer closes. `tipSide` places its tooltip (above when left out).
 */
export const CommandMenuButton = commandsWeb.component<{
	readonly children?: ReactNode;
	readonly onPress?: (() => void) | undefined;
	readonly tipSide?: "top" | "bottom" | "inline-start" | "inline-end" | undefined;
}>("menu-button");

/** The query typed in the command menu: what a page it shows filters its choices by; `""` outside the menu. */
export function useCommandMenuQuery(): string {
	return useContext(MenuQuery);
}

/** What a menu page changes in the field: the query, as a continue sets it (a folder's path to list its subfolders). */
export type CommandMenuInput = { readonly setQuery: (query: string) => void };

/** The field outside the menu: it changes nothing and shows no chip. */
const OUTSIDE: MenuInputValue = { setQuery: () => {}, chipPlace: () => 0, showChip: () => () => {} };

/** The command menu's field for the page it shows; outside the menu it changes nothing. */
export function useCommandMenuInput(): CommandMenuInput {
	return useContext(MenuInput) ?? OUTSIDE;
}

/**
 * A chip a menu page shows in the field after the pages' own (the place whose session defaults a page changes, the
 * machine a location page searches).
 */
export type CommandMenuChip = { readonly label: string; readonly onRemove: () => void };

/**
 * Shows `chip` in the command menu's field while the calling component is drawn (`undefined`: none). A page may show
 * several, in the order their callers are drawn (a parent's before its children's), whatever order they show in: the
 * last one is what Backspace in the empty field removes (`onRemove`) before it goes up a page. Outside the menu it
 * shows nothing.
 */
export function useCommandMenuChip(chip: CommandMenuChip | undefined): void {
	const input = useContext(MenuInput) ?? OUTSIDE;
	// Taken at the first render: React draws a parent before its children, so a page's chip comes before the chip of a
	// part it draws (a location page's machine after the place it changes), even when the part's shows first.
	const [place] = useState(() => input.chipPlace());
	// The newest `onRemove`, read at the removal: a page's callback is new each render, the chip is not.
	const remove = useRef(chip?.onRemove);
	useLayoutEffect(() => {
		remove.current = chip?.onRemove;
	});
	const label = chip?.label;
	useLayoutEffect(() => {
		if (label === undefined) return;
		return input.showChip(place, label, () => remove.current?.());
	}, [input, place, label]);
}

/** A page the menu opens on: its title (the chip that stands for it in the field) and what it draws. */
export type CommandMenuPage = { readonly title: string; readonly page: ReactNode };

/** Opens the command menu on `page` (or, open, shows it on top). */
export type OpenCommandMenu = (page: CommandMenuPage) => void;

/** How a control outside the menu opens it on a page: the commands plugin's own contribution, the first. */
export const CommandMenuOpener = commandsPlugin.registry<OpenCommandMenu, OpenCommandMenu | undefined>("menu-opener", {
	version: 1,
});

/**
 * Opens the command menu on a page (a location pill opening the location page); `undefined` while the commands plugin
 * is off.
 */
export function useOpenCommandMenu(): OpenCommandMenu | undefined {
	return useRegistry(CommandMenuOpener);
}
