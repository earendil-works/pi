// French catalog for pi.html-widgets.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/html-widgets";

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
		newest: "La plus récente",
		goToNewest: "Aller à la plus récente",
		errors: (count: number) => (count <= 1 ? `${formatNumber(count)} erreur` : `${formatNumber(count)} erreurs`),
		makeHtml: "HTML",
		makeMissing: "Collez le HTML du widget.",
		noVersion: "Cette version du widget n’existe pas ici.",
		noSignIn: "Ouvrir un widget nécessite une connexion.",
		editNotFound: "Le texte d’un remplacement ne figure pas dans le widget.",
		editNotUnique: "Le texte d’un remplacement figure plusieurs fois dans le widget.",
		editEmpty: "Les modifications laisseraient le widget vide.",
		tooLarge: "Le widget dépasserait 2 Mio.",
		stateRefused: "La modification de son état par le widget n’est pas valide.",
		stateTooLarge: "L’état du widget dépasserait 1 Mio.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
