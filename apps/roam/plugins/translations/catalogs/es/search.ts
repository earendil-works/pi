// Spanish catalog for pi.search.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/search";

export const catalog = {
	namespace: "pi.search",
	locale: "es",
	messages: {
		searchMessages: "Buscar mensajes…",
		searchMessagesFor: (query: string) => `Buscar «${query}» en los mensajes`,
		messagePlaceholder: "Escribe una palabra o una frase…",
		messageSearchIdle: "Buscar mensajes en todas las sesiones",
		messageTooLong: (limit: number) => `Escribe como máximo ${formatNumber(limit)} caracteres.`,
		searching: "Buscando…",
		messageSearchEmpty: "No hay mensajes que coincidan.",
		searchMatches: (count: number) => (count === 1 ? "1 resultado" : `Se muestran ${formatNumber(count)} resultados`),
		searchUnavailable: "La búsqueda de mensajes no está disponible.",
		searchRetry: "Reintentar",
		sessionName: "Sesión",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
