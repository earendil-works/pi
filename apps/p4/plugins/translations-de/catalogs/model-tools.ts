// German catalog for pi.model-tools.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/model-tools";

export const catalog = {
	namespace: "pi.model-tools",
	locale: "de",
	messages: {
		kindTitle: "Modellwerkzeuge",
		hiddenLine: "Hier deaktiviert: Agenten hier und darunter erhalten keine Modellwerkzeuge.",
		tickRead: "Ansehen, welche Werkzeuge aktiv sind",
		tickUse: "Aktive Werkzeuge verwenden",
		tickEdit: "Werkzeuge ein- und ausschalten",
		toolsNote: "Agenten nutzen die Bild- und Klassifikationsmodelle deiner Modellanbieter.",
		toolClassifiers: "Texte und Bilder klassifizieren",
		toolClassifiersLine: "Gibt eine Kategorie, eine Bewertung oder eine Ja-Nein-Antwort zurück.",
		toolImages: "Bilder erzeugen",
		toolImagesLine: "Speichert erzeugte Bilder auf dem Rechner der Sitzung.",
		cardClassifying: "Wird klassifiziert",
		cardClassified: "Klassifiziert",
		cardGenerating: "Bilder werden erzeugt",
		cardGenerated: "Bilder erzeugt",
		itemGenerated: "Erzeugt",
		cardListing: "Modelle werden aufgelistet",
		cardListed: "Modelle aufgelistet",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
