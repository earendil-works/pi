// Spanish catalog for pi.agent-to-agent.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/agent-to-agent";

export const catalog = {
	namespace: "pi.agent-to-agent",
	locale: "es",
	messages: {
		kindTitle: "Herramientas de agente a agente",
		tickRead: "Ver qué herramientas de agente a agente están activadas",
		tickUse: "Enviar mensajes a los agentes de otras sesiones, leer sus respuestas y detenerlos",
		tickEdit: "Activar y desactivar las herramientas de agente a agente",
		toolsNote:
			"El agente de una sesión envía mensajes a los agentes de las otras sesiones de su red de agentes (las sesiones que " +
			"hay debajo del lugar desde el que se aplica esto), lee sus respuestas y los detiene. Los demás solo pueden escribir a una sesión si esta lo permite.",
		hiddenLine:
			"Desactivado aquí: los agentes de aquí y de los lugares inferiores no envían mensajes a ninguna otra sesión, y ninguna se los envía a ellos.",
		toolSend: "Enviar mensajes a otras sesiones",
		toolSendLine: "Cada mensaje permite a la sesión responder una vez.",
		toolAnswer: "Leer las respuestas de otras sesiones",
		toolStop: "Detener el trabajo de otras sesiones",
		toolList: "Listar las sesiones a las que puede enviar mensajes",
		inbox: "Mensajes de otras sesiones",
		inboxOpen: "De cualquier sesión de su red de agentes",
		inboxReplies: "Solo respuestas a sus propios mensajes",
		inboxDefault: "Su valor predeterminado",
		inboxDefaultPrivate: "Su valor predeterminado mientras la sesión sea Privada: solo respuestas",
		shareSession: (place: string) =>
			"Las personas de aquí pueden enviar mensajes a las otras sesiones de la red de agentes de " +
			`${place}, leer sus respuestas y detenerlas a través de su agente.`,
		sharePlace: (place: string) =>
			"Las personas de aquí pueden enviar mensajes a las otras sesiones de la red de agentes de " +
			`${place}, leer sus respuestas y detenerlas a través de los agentes de las sesiones de aquí.`,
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
