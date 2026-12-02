// The layout plugin's texts (decision 65): what its controls are called for those who listen to the page, and the
// close menu's items.

import { defineMessages } from "@earendil-works/p4/v1";

/** The layout plugin's messages, by key. */
export const messages = defineMessages("layout", {
	en: {
		resize: "Resize",
		close: (pane: string) => `Close ${pane}`,
		closeTab: "Close",
		closeOthers: "Close others",
		closeRight: "Close to the right",
		closeAll: "Close all",
		hiddenTabs: (count: number) => `${count} more tabs`,
		tabs: "Tabs",
	},
});
