// Spanish catalog for pi.docs.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/docs";

export const catalog = {
	namespace: "pi.docs",
	locale: "es",
	messages: {
		kindTitle: "Herramientas de documentación",
		toolsNote: "Los agentes pueden consultar la documentación de Pi Roam y de sus complementos.",
		toolsHidden:
			"Desactivado aquí: los agentes de aquí y de los lugares inferiores no reciben herramientas de documentación.",
		toolList: "Listar la documentación y sus resúmenes",
		toolRead: "Leer la documentación y sus secciones",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
