// German catalog for pi.docs.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/docs";

export const catalog = {
	namespace: "pi.docs",
	locale: "de",
	messages: {
		kindTitle: "Dokumentation",
		toolsNote: "Welche Werkzeuge zum Lesen der Dokumentation von Pi Roam die Agenten hier verwenden dürfen.",
		toolsHidden: "Hier deaktiviert: Agenten hier und darunter erhalten keine Dokumentationswerkzeuge.",
		toolList: "Dokumentation auflisten",
		toolRead: "Dokumentation lesen",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
