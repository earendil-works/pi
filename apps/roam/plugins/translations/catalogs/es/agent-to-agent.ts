// Spanish catalog for pi.agent-to-agent.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/agent-to-agent";

export const catalog = {
	namespace: "pi.agent-to-agent",
	locale: "es",
	messages: {
		kindTitle: "De agente a agente",
		tickRead: "Ver qué herramientas de agente a agente están activadas",
		tickUse: "Enviar mensajes a los agentes de otras sesiones, leer sus respuestas y detener su trabajo",
		tickEdit: "Activar y desactivar las herramientas de agente a agente",
		toolsNote:
			"El agente de una sesión puede enviar mensajes a los agentes de otras sesiones de su red de agentes, leer sus respuestas y detener su trabajo. La red de agentes son las sesiones que hay debajo del lugar desde el que se aplica esto. Cada sesión elige qué sesiones pueden escribirle.",
		hiddenLine:
			"Desactivado aquí: los agentes de aquí y de los lugares inferiores no pueden enviar mensajes a otras sesiones, y ninguna sesión puede enviárselos a ellos.",
		toolSend: "Enviar mensajes a otras sesiones",
		toolSendLine: "Cada mensaje permite a la sesión responder una vez.",
		toolAnswer: "Leer las respuestas de otras sesiones",
		toolStop: "Detener el trabajo de otras sesiones",
		toolList: "Listar las sesiones a las que enviar mensajes",
		inbox: "Mensajes de otras sesiones",
		inboxOpen: "De cualquier sesión de su red de agentes",
		inboxReplies: "Solo respuestas a sus propios mensajes",
		inboxDefault: "Valor predeterminado",
		inboxDefaultPrivate: "Valor predeterminado para una sesión Privada",
		shareSession: (place: string) =>
			`Las personas de aquí pueden usar el agente de esta sesión para enviar mensajes a las otras sesiones de la red de agentes de ${place}, leer sus respuestas y detener su trabajo.`,
		sharePlace: (place: string) =>
			`Las personas de aquí pueden usar los agentes de las sesiones de aquí para enviar mensajes a las otras sesiones de la red de agentes de ${place}, leer sus respuestas y detener su trabajo.`,
		cardSent: "Mensaje enviado a otra sesión",
		cardSending: "Enviando un mensaje a otra sesión",
		cardAnswers: "Respuestas de otra sesión leídas",
		cardReadingAnswers: "Leyendo las respuestas de otra sesión",
		cardStopped: "Otra sesión detenida",
		cardStopping: "Deteniendo otra sesión",
		cardListed: "Listadas las sesiones a las que escribir",
		cardListing: "Listando las sesiones a las que escribir",
		cardInboxRead: "Recepción de mensajes de una sesión leída",
		cardInboxReading: "Leyendo la recepción de mensajes de una sesión",
		cardInboxSet: "Recepción de mensajes de una sesión configurada",
		cardInboxSetting: "Configurando la recepción de mensajes de una sesión",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
