// German catalog for pi.context.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/context";

export const catalog = {
	namespace: "pi.context",
	locale: "de",
	messages: {
		kindTitle: "Kontextwerkzeuge",
		hiddenLine: "Hier deaktiviert: Agenten hier und darunter erhalten keine Kontextwerkzeuge.",
		tickRead: "Ansehen, welche Kontextwerkzeuge aktiv sind",
		tickUse: "Aktive Kontextwerkzeuge verwenden",
		tickEdit: "Kontextwerkzeuge ein- und ausschalten und ihre Werte ändern",
		toolsNote:
			"Agenten können frühere Nachrichten ihrer eigenen Unterhaltung auch nach einer Zusammenfassung oder Übergabe durchsuchen und lesen.",
		toolSearch: "Frühere Nachrichten durchsuchen",
		toolRead: "Frühere Nachrichten lesen",
		toolHandoff: "An einen neuen Kontext übergeben",
		toolHandoffLine: "Nur wenn eine Person darum bittet.",
		searchLimit: "Standardlimit für die Suche",
		searchLimitLine: "Agenten können für jede Suche ein anderes Limit angeben.",
		hits: (count: number) => (count === 1 ? "1 Treffer" : `${formatNumber(count)} Treffer`),
		cardSearched: "Verlauf der Unterhaltung durchsucht",
		cardSearching: "Verlauf der Unterhaltung wird durchsucht",
		cardRead: "Verlauf der Unterhaltung gelesen",
		cardReading: "Verlauf der Unterhaltung wird gelesen",
		cardHandoff: "Kontextübergabe",
		cardHandingOff: "Kontext wird übergeben",
		cardHandoffTimes: (count: number) =>
			count === 1 ? "Kontextübergabe" : `${formatNumber(count)} Kontextübergaben`,
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
