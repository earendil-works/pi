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
		unsaved: "Este navegador no pudo guardar estos comentarios, así que se perderán al cerrar la página.",
		comment: "Comentar",
		commentLabel: "Tu comentario",
		add: "Añadir",
		cancel: "Cancelar",
		comments: (count: number) =>
			count === 1 ? "1 comentario por enviar" : `${formatNumber(count)} comentarios por enviar`,
		deleted: "Este texto se eliminó del documento.",
		send: "Enviar",
		clear: "Borrar todos",
		remove: "Quitar",
		tooLarge: "El documento superaría los 2 MiB. Acórtalo y vuelve a intentarlo.",
		noSession: "Este documento no está en ninguna sesión, así que no hay ningún agente al que enviar comentarios.",
		mayNotSend: "No puedes enviar mensajes al agente de esta sesión.",
		tooLong: "Estos comentarios son demasiado largos para enviarlos de una vez. Envía menos cada vez.",
		cannotAdd:
			"Los comentarios por enviar cambiaron mientras tanto, así que no se puede añadir este comentario. Envíalos o bórralos primero.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
