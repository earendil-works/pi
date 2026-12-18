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
		toolsNote:
			"Agenten erzeugen Bilder und klassifizieren Texte und Bilder, mit den Modellen, die deine Modellanbieter bieten.",
		toolClassifiers: "Klassifizieren",
		toolClassifiersLine: "Beantwortet Fragen zu Texten und Bildern mit einem Klassifikationsmodell.",
		toolImages: "Bilder erzeugen",
		toolImagesLine: "Schreibt die Bilder eines Bildmodells auf die Maschine der Sitzung.",
		cardClassifying: "Wird klassifiziert",
		cardClassified: "Klassifiziert",
		cardGenerating: "Bilder werden erzeugt",
		cardGenerated: "Bilder erzeugt",
		itemGenerated: "Erzeugt",
		cardListing: "Modelle werden aufgelistet",
		cardListed: "Modelle aufgelistet",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
