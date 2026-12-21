// French catalog for pi.context.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/context";

export const catalog = {
	namespace: "pi.context",
	locale: "fr",
	messages: {
		kindTitle: "Outils de contexte",
		hiddenLine: "Désactivé ici : les agents d’ici et en dessous n’ont aucun outil de contexte.",
		tickRead: "Voir quels outils de contexte sont activés",
		tickUse: "Utiliser les outils de contexte activés",
		tickEdit: "Activer ou désactiver les outils de contexte et modifier leurs valeurs",
		toolsNote:
			"Les agents peuvent rechercher et lire les messages précédents de leur propre conversation, même après un compactage ou une passation.",
		toolSearch: "Rechercher dans les messages précédents",
		toolRead: "Lire les messages précédents",
		toolHandoff: "Passer la main à un nouveau contexte",
		toolHandoffLine: "Uniquement quand une personne le demande.",
		searchLimit: "Limite de recherche par défaut",
		searchLimitLine: "Les agents peuvent demander une limite différente pour chaque recherche.",
		hits: (count: number) => (count <= 1 ? `${formatNumber(count)} résultat` : `${formatNumber(count)} résultats`),
		cardSearched: "Recherche effectuée dans l’historique de la conversation",
		cardSearching: "Recherche dans l’historique de la conversation",
		cardRead: "Historique de la conversation lu",
		cardReading: "Lecture de l’historique de la conversation",
		cardHandoff: "Passation de contexte",
		cardHandingOff: "Passation du contexte en cours",
		cardHandoffTimes: (count: number, place: "first" | "later") =>
			count <= 1
				? `${place === "first" ? "Passation" : "passation"} de contexte`
				: `${formatNumber(count)} passations de contexte`,
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
