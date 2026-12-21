// The coding app's sidebar and side panel commands (target §21, "Commands and keys"), handled by the parts of the app
// that hold what they change. Show sidebar and Hide sidebar by the app's frame (`SidebarCommands`): on a desktop the
// sidebar's collapse, the one the collapse control writes (Show while collapsed, Hide while expanded); on a phone Show
// opens the drawer while it is closed (a pick in the command menu closes the menu before it runs, so the drawer's sheet
// opens after the menu's closed and never closes with it). Hide things, Show content and Show all things by the app's
// frame (`RailThingsCommands`): the rail's things switch, the one its foot's button turns (each offered while the
// switch is elsewhere), also while the sidebar is collapsed or the drawer closed, where the switch shows once the rail
// does. Close side panel
// by a session's frame (`SidePanelCommand`), in its command scope, while any view beside the transcript is open in its
// area: it closes the focused view if one beside the transcript is focused, else the one most recently opened or shown
// (an agent's open beside, a tab picked, a view focused and left), as its tab's ×, the focus going to its neighbour. No
// default keys: Cmd+B and Ctrl+B are the browsers' bookmarks.

import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import {
	CloseIcon,
	type Command,
	command,
	DockToRightIcon,
	MenuIcon,
	useCommand,
} from "@earendil-works/pi-roam/v1/web";
import { groupsOf, type PaneId, panesOf } from "@earendil-works/pi-roam/v1/web/layout";
import { type RefObject, useEffect, useRef } from "react";
import { TRANSCRIPT } from "./area-grid.ts";
import type { AreaMoves } from "./area-moves.ts";
import { messages } from "./messages.ts";
import { codingPlugin } from "./plugin.ts";
import type { RailThings } from "./rail-model.ts";
import { THINGS_ICONS } from "./rail-things-icons.tsx";

/** Show sidebar: the desktop's sidebar expanded, the phone's drawer opened. */
export const ShowSidebar: Command = {
	id: codingPlugin.id("show-sidebar"),
	title: messages.message("showSidebar"),
	icon: MenuIcon,
};

/** Hide sidebar: the desktop's sidebar collapsed. */
export const HideSidebar: Command = {
	id: codingPlugin.id("hide-sidebar"),
	title: messages.message("hideSidebar"),
	icon: DockToRightIcon,
};

/** Hide things: the rail shows places and sessions only. */
export const HideThings: Command = {
	id: codingPlugin.id("hide-things"),
	title: messages.message("hideThings"),
	icon: THINGS_ICONS.none,
};

/** Show content: each level of the rail shows its content (things with a view of their own) first. */
export const ShowContent: Command = {
	id: codingPlugin.id("show-content"),
	title: messages.message("showContent"),
	icon: THINGS_ICONS.content,
};

/** Show all things: each level of the rail shows all its things, each session its own when opened. */
export const ShowAllThings: Command = {
	id: codingPlugin.id("show-all-things"),
	title: messages.message("showAllThings"),
	icon: THINGS_ICONS.all,
};

/** Close side panel: a view beside the transcript closed. */
export const CloseSidePanel: Command = {
	id: codingPlugin.id("close-side-panel"),
	title: messages.message("closeSidePanel"),
	icon: CloseIcon,
};

/** Declares the sidebar and side panel commands from the coding plugin's web facet. */
export function paneCommands(self: FacetSelf): void {
	command(self, ShowSidebar);
	command(self, HideSidebar);
	command(self, HideThings);
	command(self, ShowContent);
	command(self, ShowAllThings);
	command(self, CloseSidePanel);
}

/**
 * The app frame's sidebar commands: on a desktop Show while `collapsed`, else Hide (`setCollapsed`); on a phone Show
 * while the drawer is closed (`openDrawer`).
 */
export function SidebarCommands(props: {
	readonly narrow: boolean;
	readonly collapsed: boolean;
	readonly setCollapsed: (collapsed: boolean) => void;
	readonly drawerOpen: boolean;
	readonly openDrawer: () => void;
}) {
	const { narrow, collapsed, setCollapsed, drawerOpen, openDrawer } = props;
	const show = narrow ? (drawerOpen ? undefined : openDrawer) : collapsed ? () => setCollapsed(false) : undefined;
	useCommand(ShowSidebar, show);
	useCommand(HideSidebar, !narrow && !collapsed ? () => setCollapsed(true) : undefined);
	return null;
}

/** The app frame's things commands: each while the rail's things switch (`shown`) is elsewhere, through `show`. */
export function RailThingsCommands({
	shown,
	show,
}: {
	readonly shown: RailThings;
	readonly show: (things: RailThings) => void;
}) {
	useCommand(HideThings, shown === "none" ? undefined : () => show("none"));
	useCommand(ShowContent, shown === "content" ? undefined : () => show("content"));
	useCommand(ShowAllThings, shown === "all" ? undefined : () => show("all"));
	return null;
}

/** A session frame's Close side panel, while a view beside the transcript is open in its area (`moves`). */
export function SidePanelCommand({ moves }: { readonly moves: AreaMoves }) {
	const recent = useRecentViews(moves);
	const { act, focused, grid } = moves;
	const open = panesOf(grid.tree).filter((pane) => pane !== TRANSCRIPT);
	useCommand(
		CloseSidePanel,
		open.length === 0 ? undefined : () => act.close([closing(focused, recent.current, open)]),
	);
	return null;
}

/**
 * The view Close side panel closes: the focused one beside the transcript; with the transcript focused, the one most
 * recently opened or shown (`recent`, the oldest first) that is still open (`open`).
 */
function closing(focused: PaneId, recent: readonly PaneId[], open: readonly PaneId[]): PaneId {
	if (focused !== TRANSCRIPT) return focused;
	// Before the first effect ran (or a view it hasn't seen yet): the last in the tree's order.
	return recent.findLast((pane) => open.includes(pane)) ?? open[open.length - 1]!;
}

/**
 * The views beside the transcript in the order they were last opened or shown (the oldest first): a view joining the
 * area, a view becoming its group's shown tab or the focused view goes last. Kept for the frame's life: at the first
 * render the open views count in their tree order, so after a reload the last group's shown view is the latest.
 */
function useRecentViews(moves: AreaMoves): RefObject<readonly PaneId[]> {
	const recent = useRef<readonly PaneId[]>([]);
	const shown = useRef<ReadonlySet<PaneId>>(new Set());
	const { grid, focused } = moves;
	useEffect(() => {
		const open = panesOf(grid.tree).filter((pane) => pane !== TRANSCRIPT);
		const active = new Set(groupsOf(grid.tree).flatMap((group) => (group.active === null ? [] : [group.active])));
		const kept = recent.current.filter((pane) => open.includes(pane));
		const joined = open.filter((pane) => !kept.includes(pane));
		const newlyShown = open.filter((pane) => active.has(pane) && !shown.current.has(pane) && !joined.includes(pane));
		const latest = [...newlyShown, ...joined, ...(focused === TRANSCRIPT ? [] : [focused])];
		recent.current = [...kept.filter((pane) => !latest.includes(pane)), ...new Set(latest)];
		shown.current = active;
	}, [grid.tree, focused]);
	return recent;
}
