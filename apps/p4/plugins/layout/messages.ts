// The layout plugin's texts (decision 65): what its controls are called for those who listen to the page, and the
// close menu's items.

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
	},
});
