// The layout plugin's texts: what its controls are called for those who listen to the page, and the close menu's items.

import { layoutPlugin } from "./plugin.ts";

/** The layout plugin's messages, by key. */
export const messages = layoutPlugin.messages({
	en: {
		// The plugin's title (its `pluginTitle`: the Plugins page, the add sheet's rows).
		plugin: "Pane layout",
		resize: "Resize",
		close: (pane: string) => `Close ${pane}`,
		closeTab: "Close",
		closeOthers: "Close others",
		closeRight: "Close to the right",
		closeAll: "Close all",
		hiddenTabs: (count: number) => `${count} more tabs`,
		unseen: "New",
		tabs: "Tabs",
		// The ⋯ at a group's band's end: the close menu of the tab in use.
		groupMenu: "Tab actions",
		// The pane commands (`pane-commands.tsx`).
		focusLeft: "Focus the pane to the left",
		focusRight: "Focus the pane to the right",
		focusUp: "Focus the pane above",
		focusDown: "Focus the pane below",
		moveLeft: "Move the pane left",
		moveRight: "Move the pane right",
		moveUp: "Move the pane up",
		moveDown: "Move the pane down",
		splitRight: "Split the pane to the right",
		splitDown: "Split the pane down",
		closePane: "Close the pane",
		zoomPane: "Zoom the pane",
		previousTab: "Previous tab",
		nextTab: "Next tab",
		goToTab: "Go to tab…",
		selectAll: "Select all",
	},
});
