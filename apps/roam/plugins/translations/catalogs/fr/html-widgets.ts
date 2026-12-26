// French catalog for pi.html-widgets.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/html-widgets";

export const catalog = {
	namespace: "pi.html-widgets",
	locale: "fr",
	messages: {
		kindTitle: "Widget",
		view: "Widget",
		tickRead: "Lire",
		tickWrite: "Écrire",
		tickSource: "Lire le code source",
		frameTitle: "Le widget",
		version: (version: number) => `Version ${version}`,
		makeHtml: "HTML",
		makeMissing: "Collez le HTML du widget.",
		noVersion: "Cette version du widget n’existe pas ici.",
		noSignIn: "Ouvrir un widget nécessite une connexion.",
		editNotFound: "Le texte d’un remplacement ne figure pas dans le widget.",
		editNotUnique: "Le texte d’un remplacement figure plusieurs fois dans le widget.",
		editEmpty: "Les modifications laisseraient le widget vide.",
		tooLarge: "Le widget dépasserait 2 Mio.",
		stateRefused: "Le changement d’état demandé par le widget n’est pas valide.",
		stateTooLarge: "L’état du widget dépasserait 1 Mio.",
		toolsTitle: "Outils de widgets",
		toolsNote: "Les agents créent des widgets pour les personnes : graphiques, formulaires, petits outils.",
		toolsHidden: "Désactivé ici : les agents d’ici et en dessous n’ont aucun outil de widgets.",
		toolRead: "Lire comment un widget est construit",
		toolWrite: "Réécrire des widgets",
		toolWriteLine: "Remplace tout le widget par une nouvelle version.",
		toolEdit: "Modifier des widgets",
		toolEditLine: "Une nouvelle version dont des parties changent.",
		toolState: "Lire les données enregistrées",
		toolStateLine: "Ce que des personnes ont saisi ou fait dans un widget.",
		toolChangeState: "Modifier les données enregistrées",
		toolErrors: "Voir ce qui ne va pas dans un widget",
		toolFrames: "Voir qui a ouvert un widget",
		toolRun: "Exécuter du code dans les widgets ouverts",
		toolRunLine: "S’exécute sur l’écran de quiconque a ouvert le widget.",
		toolMake: "Créer des widgets",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
