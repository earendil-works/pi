// The layout plugin's texts: what its controls are called for those who listen to the page, and the close menu's items.

import { layoutPlugin } from "./plugin.ts";

/** The layout plugin's messages, by key. */
export const messages = layoutPlugin.messages({
	en: {
		resize: "Resize",
		close: (pane: string) => `Close ${pane}`,
		closeTab: "Close",
		closeOthers: "Close others",
		closeRight: "Close to the right",
		closeAll: "Close all",
		openTabs: (count: number) => `Tabs · ${count}`,
		unseen: "New",
		tabs: "Tabs",
		// The ⋯ at the end of a group's tabs or the phone strip.
		groupMenu: "Tab actions",
		// A tab's own ⋯ on its row in the phone's list of tabs.
		tabMenu: (tab: string) => `Actions for ${tab}`,
		// The arrow from a tab's page back to that list.
		backToTabs: "Back to tabs",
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
