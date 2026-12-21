// Spanish catalog for pi.markdown-documents.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/markdown-documents";

export const catalog = {
	namespace: "pi.markdown-documents",
	locale: "es",
	messages: {
		kindTitle: "Documento",
		tickRead: "Leer",
		tickWrite: "Escribir",
		view: "Documento",
		edit: "Editar",
		done: "Listo",
		source: "Markdown",
		empty: "Este documento está vacío.",
		unsaved: "Estos comentarios no se pueden guardar en este dispositivo.",
		comment: "Comentar",
		commentLabel: "Tu comentario",
		add: "Añadir",
		cancel: "Cancelar",
		comments: (count: number) =>
			count === 1 ? "1 comentario por enviar" : `${formatNumber(count)} comentarios por enviar`,
		deleted: "Su texto se eliminó.",
		send: "Enviar",
		clear: "Borrar todos",
		remove: "Quitar",
		tooLarge: "El documento superaría los 2 MiB.",
		noSession: "Los comentarios van al agente de la sesión en la que está el documento: este no está en ninguna.",
		mayNotSend: "No puedes enviar mensajes al agente de esta sesión.",
		tooLong: "Estos comentarios son demasiado largos para enviarlos de una vez: envía menos.",
		cannotAdd:
			"Este comentario no se puede añadir ahora: los comentarios por enviar cambiaron. Envíalos o bórralos primero.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
