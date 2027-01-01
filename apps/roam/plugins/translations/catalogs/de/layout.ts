// German catalog for pi.layout.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/web/layout";

export const catalog = {
	namespace: "pi.layout",
	locale: "de",
	messages: {
		resize: "Größe ändern",
		close: (pane: string) => `${pane} schließen`,
		closeTab: "Schließen",
		closeOthers: "Andere schließen",
		closeRight: "Rechts davon schließen",
		closeAll: "Alle schließen",
		openTabs: (count: number) => `Tabs · ${formatNumber(count)}`,
		unseen: "Neu",
		tabs: "Tabs",
		groupMenu: "Tab-Aktionen",
		tabMenu: (tab: string) => `Aktionen für ${tab}`,
		backToTabs: "Zurück zu den Tabs",
		focusLeft: "Bereich links fokussieren",
		focusRight: "Bereich rechts fokussieren",
		focusUp: "Bereich darüber fokussieren",
		focusDown: "Bereich darunter fokussieren",
		moveLeft: "Bereich nach links verschieben",
		moveRight: "Bereich nach rechts verschieben",
		moveUp: "Bereich nach oben verschieben",
		moveDown: "Bereich nach unten verschieben",
		splitRight: "Bereich nach rechts teilen",
		splitDown: "Bereich nach unten teilen",
		closePane: "Bereich schließen",
		zoomPane: "Bereich maximieren",
		previousTab: "Vorheriger Tab",
		nextTab: "Nächster Tab",
		goToTab: "Zu Tab wechseln…",
		selectAll: "Alles auswählen",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
