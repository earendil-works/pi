// French catalog for pi.model-tools.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/model-tools";

export const catalog = {
	namespace: "pi.model-tools",
	locale: "fr",
	messages: {
		kindTitle: "Outils de modèles",
		hiddenLine: "Désactivé ici : les agents d’ici et en dessous n’ont aucun outil de modèles.",
		tickRead: "Voir quels outils sont activés",
		tickUse: "Utiliser les outils activés",
		tickEdit: "Activer et désactiver des outils",
		toolsNote:
			"Les agents utilisent les modèles d’image et de classification disponibles auprès de vos fournisseurs de modèles.",
		toolClassifiers: "Classer du texte et des images",
		toolClassifiersLine: "Renvoie une étiquette, un score ou une réponse par oui ou non.",
		toolImages: "Générer des images",
		toolImagesLine: "Enregistre les images générées sur la machine de la session.",
		cardClassifying: (model: string) => `Classification avec ${model}`,
		cardClassifyingNothing: "Classification",
		cardClassified: (model: string) => `Classification effectuée avec ${model}`,
		cardClassifiedNothing: "Classification effectuée",
		cardGenerating: (model: string) => `Génération d’images avec ${model}`,
		cardGeneratingNothing: "Génération d’images",
		cardGenerated: (model: string) => `Images générées avec ${model}`,
		cardGeneratedNothing: "Images générées",
		itemGenerated: "Générée",
		cardListingImage: "Récupération des modèles d’image",
		cardListingClassifier: "Récupération des modèles de classification",
		cardListingNothing: "Récupération des modèles",
		cardListedImage: "Modèles d’image listés",
		cardListedClassifier: "Modèles de classification listés",
		cardListedNothing: "Modèles listés",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
