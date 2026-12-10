// German catalog for pi.tools.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/tools";

export const catalog = {
	namespace: "pi.tools",
	locale: "de",
	messages: {
		plugin: "Programmierwerkzeuge",
		kindTitle: "Programmierwerkzeuge",
		hiddenLine: "Hier deaktiviert: Agenten hier und darunter erhalten keine Programmierwerkzeuge.",
		tickRead: "Ansehen, welche Werkzeuge aktiv sind",
		tickUse: "Aktive Werkzeuge verwenden",
		tickEdit: "Werkzeuge ein- und ausschalten",
		toolsNote: "Welche Werkzeuge die Agenten hier verwenden dürfen.",
		toolRead: "Dateien lesen",
		toolWrite: "Dateien schreiben",
		toolEdit: "Dateien bearbeiten",
		toolBash: "Befehle ausführen",
		toolBashLine: "Kann auch Dateien ändern.",
		toolsSection: "Werkzeuge",
		toolsLine: "Die Werkzeuge, mit denen die Agenten der Sitzungen hier arbeiten.",
		cardRead: "Gelesen",
		cardWrite: "Geschrieben",
		cardEdit: "Bearbeitet",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
