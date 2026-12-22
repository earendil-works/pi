// French catalog for pi.html-widgets.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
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
		newest: "Dernière",
		goToNewest: "Aller à la dernière",
		errors: (count: number) => (count <= 1 ? `${formatNumber(count)} erreur` : `${formatNumber(count)} erreurs`),
		makeHtml: "HTML",
		makeMissing: "Collez le HTML du widget.",
		noVersion: "Cette version du widget n’existe pas.",
		noSignIn: "Connectez-vous pour ouvrir ce widget.",
		editNotFound: "Le texte d’un remplacement ne figure pas dans le widget.",
		editNotUnique: "Le texte d’un remplacement figure plusieurs fois dans le widget.",
		editEmpty: "Les modifications laisseraient le widget vide.",
		tooLarge: "Le widget dépasserait 2 Mio. Raccourcissez son HTML et réessayez.",
		stateRefused: "Le widget a tenté une modification non valide de son état, rien n’a donc été enregistré.",
		stateTooLarge: "L’état du widget dépasserait 1 Mio, rien n’a donc été enregistré.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
