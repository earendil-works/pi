// German catalog for pi.model-tools.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/model-tools";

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
		cardClassifying: (model: string) => `Wird mit ${model} klassifiziert`,
		cardClassifyingNothing: "Wird klassifiziert",
		cardClassified: (model: string) => `Mit ${model} klassifiziert`,
		cardClassifiedNothing: "Klassifiziert",
		cardGenerating: (model: string) => `Bilder werden mit ${model} erzeugt`,
		cardGeneratingNothing: "Bilder werden erzeugt",
		cardGenerated: (model: string) => `Bilder mit ${model} erzeugt`,
		cardGeneratedNothing: "Bilder erzeugt",
		itemGenerated: "Erzeugt",
		cardListingImage: "Bildmodelle werden aufgelistet",
		cardListingClassifier: "Klassifikationsmodelle werden aufgelistet",
		cardListingNothing: "Modelle werden aufgelistet",
		cardListedImage: "Bildmodelle aufgelistet",
		cardListedClassifier: "Klassifikationsmodelle aufgelistet",
		cardListedNothing: "Modelle aufgelistet",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
