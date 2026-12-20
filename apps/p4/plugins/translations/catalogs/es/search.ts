// Spanish catalog for pi.search.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/search";

export const catalog = {
	namespace: "pi.search",
	locale: "es",
	messages: {
		searchMessages: "Buscar mensajes…",
		searchMessagesFor: (query: string) => `Buscar «${query}» en los mensajes`,
		messagePlaceholder: "Escribe una palabra o una frase…",
		messageSearchIdle: "Buscar mensajes en todas las sesiones",
		messageTooLong: (limit: number) => `Escribe como máximo ${limit} caracteres.`,
		searching: "Buscando…",
		messageSearchEmpty: "No hay mensajes que coincidan.",
		searchMatches: (count: number) => (count === 1 ? "1 resultado" : `${count} resultados mostrados`),
		searchUnavailable: "La búsqueda de mensajes no está disponible.",
		searchRetry: "Reintentar",
		sessionName: "Sesión",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
