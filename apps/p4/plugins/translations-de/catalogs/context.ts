// German catalog for pi.context.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/context";

export const catalog = {
	namespace: "pi.context",
	locale: "de",
	messages: {
		kindTitle: "Kontextwerkzeuge",
		hiddenLine: "Hier deaktiviert: Agenten hier und darunter erhalten keine Kontextwerkzeuge.",
		tickRead: "Ansehen, welche Kontextwerkzeuge aktiv sind",
		tickUse: "Aktive Kontextwerkzeuge verwenden",
		tickEdit: "Kontextwerkzeuge schalten und ihre Werte ändern",
		toolsNote:
			"Agenten können frühere Nachrichten ihres eigenen Gesprächs auch nach einer Verdichtung oder Übergabe durchsuchen und lesen.",
		toolSearch: "Frühere Nachrichten durchsuchen",
		toolRead: "Frühere Nachrichten lesen",
		toolHandoff: "An einen frischen Kontext übergeben",
		toolHandoffLine: "Nur wenn eine Person darum bittet.",
		searchLimit: "Standardlimit für die Suche",
		searchLimitLine: "Agenten können für jede Suche ein anderes Limit angeben.",
		hits: (count: number) => (count === 1 ? "1 Treffer" : `${count} Treffer`),
		cardSearched: "Gesprächsverlauf durchsucht",
		cardSearching: "Gesprächsverlauf wird durchsucht",
		cardRead: "Gesprächsverlauf gelesen",
		cardReading: "Gesprächsverlauf wird gelesen",
		cardHandoff: "Kontextübergabe",
		cardHandingOff: "Kontext wird übergeben",
		cardHandoffTimes: (count: number) => (count === 1 ? "Kontextübergabe" : `${count} Kontextübergaben`),
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
