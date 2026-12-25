// German catalog for pi.docs.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/docs";

export const catalog = {
	namespace: "pi.docs",
	locale: "de",
	messages: {
		kindTitle: "Dokumentationswerkzeuge",
		toolsNote: "Agenten können die Dokumentation zu Pi Roam und seinen Plugins nachschlagen.",
		toolsHidden: "Hier deaktiviert: Agenten hier und darunter erhalten keine Dokumentationswerkzeuge.",
		toolList: "Dokumentation und Zusammenfassungen auflisten",
		toolRead: "Dokumentation und Abschnitte lesen",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
