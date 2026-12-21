// French catalog for pi.search.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/search";

export const catalog = {
	namespace: "pi.search",
	locale: "fr",
	messages: {
		searchMessages: "Rechercher dans les messages…",
		searchMessagesFor: (query: string) => `Rechercher « ${query} » dans les messages`,
		messagePlaceholder: "Saisissez un mot ou une expression…",
		messageSearchIdle: "Rechercher dans les messages de toutes les sessions",
		messageTooLong: (limit: number) => `Saisissez au plus ${formatNumber(limit)} caractères.`,
		searching: "Recherche…",
		messageSearchEmpty: "Aucun message correspondant.",
		searchMatches: (count: number) =>
			count === 1 ? "1 résultat" : `${formatNumber(count)} ${count < 1 ? "résultat affiché" : "résultats affichés"}`,
		searchUnavailable: "La recherche dans les messages n’est pas disponible.",
		searchRetry: "Réessayer",
		sessionName: "Session",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
