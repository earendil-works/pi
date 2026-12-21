// Spanish catalog for pi.context.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/context";

export const catalog = {
	namespace: "pi.context",
	locale: "es",
	messages: {
		kindTitle: "Herramientas de contexto",
		hiddenLine:
			"Desactivado aquí: los agentes de aquí y de los lugares inferiores no reciben herramientas de contexto.",
		tickRead: "Ver qué herramientas de contexto están activadas",
		tickUse: "Usar las herramientas de contexto activadas",
		tickEdit: "Activar o desactivar herramientas de contexto y cambiar sus valores",
		toolsNote:
			"Los agentes pueden buscar y leer mensajes anteriores de su propia conversación, incluso después de una compactación o un traspaso.",
		toolSearch: "Buscar mensajes anteriores",
		toolRead: "Leer mensajes anteriores",
		toolHandoff: "Traspasar a un contexto nuevo",
		toolHandoffLine: "Solo cuando una persona lo pida.",
		searchLimit: "Límite de búsqueda predeterminado",
		searchLimitLine: "Los agentes pueden pedir un límite distinto en cada búsqueda.",
		hits: (count: number) => (count === 1 ? "1 resultado" : `${formatNumber(count)} resultados`),
		cardSearched: "Búsqueda en el historial de la conversación",
		cardSearching: "Buscando en el historial de la conversación",
		cardRead: "Historial de la conversación leído",
		cardReading: "Leyendo el historial de la conversación",
		cardHandoff: "Traspaso de contexto",
		cardHandingOff: "Traspasando el contexto",
		cardHandoffTimes: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Traspaso" : "traspaso"} de contexto`
				: `${formatNumber(count)} traspasos de contexto`,
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
