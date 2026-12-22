// German catalog for pi.markdown-documents.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/markdown-documents";

export const catalog = {
	namespace: "pi.markdown-documents",
	locale: "de",
	messages: {
		kindTitle: "Dokument",
		tickRead: "Lesen",
		tickWrite: "Schreiben",
		view: "Dokument",
		edit: "Bearbeiten",
		done: "Fertig",
		source: "Markdown",
		empty: "Dieses Dokument ist leer.",
		unsaved:
			"Dieser Browser konnte die Kommentare nicht speichern, sie gehen also verloren, wenn du die Seite schließt.",
		comment: "Kommentieren",
		commentLabel: "Dein Kommentar",
		add: "Hinzufügen",
		cancel: "Abbrechen",
		comments: (count: number) =>
			count === 1 ? "1 Kommentar zum Senden" : `${formatNumber(count)} Kommentare zum Senden`,
		deleted: "Dieser Text wurde aus dem Dokument gelöscht.",
		send: "Senden",
		clear: "Alle verwerfen",
		remove: "Entfernen",
		tooLarge: "Das Dokument wäre größer als 2 MiB. Kürze es und versuche es erneut.",
		noSession:
			"Dieses Dokument liegt in keiner Sitzung, daher gibt es keinen Agenten, an den Kommentare gehen können.",
		mayNotSend: "Du darfst dem Agenten dieser Sitzung keine Nachrichten senden.",
		tooLong: "Diese Kommentare sind zu lang, um sie auf einmal zu senden. Sende weniger auf einmal.",
		cannotAdd:
			"Die zu sendenden Kommentare haben sich inzwischen geändert, daher kann dieser Kommentar nicht hinzugefügt werden. Sende oder verwirf sie zuerst.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
