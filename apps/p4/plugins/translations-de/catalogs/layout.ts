// German catalog for pi.layout.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/web/layout";

export const catalog = {
	namespace: "pi.layout",
	locale: "de",
	messages: {
		plugin: "Bereichslayout",
		resize: "Größe ändern",
		close: (pane: string) => `${pane} schließen`,
		closeTab: "Schließen",
		closeOthers: "Andere schließen",
		closeRight: "Rechts davon schließen",
		closeAll: "Alle schließen",
		hiddenTabs: (count: number) => (count === 1 ? "1 weiterer Tab" : `${count} weitere Tabs`),
		unseen: "Neu",
		tabs: "Tabs",
		groupMenu: "Tab-Aktionen",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
