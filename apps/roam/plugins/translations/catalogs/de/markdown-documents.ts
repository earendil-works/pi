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
		unsaved: "Diese Kommentare können auf diesem Gerät nicht gespeichert werden.",
		comment: "Kommentieren",
		commentLabel: "Dein Kommentar",
		add: "Hinzufügen",
		cancel: "Abbrechen",
		comments: (count: number) =>
			count === 1 ? "1 Kommentar zum Senden" : `${formatNumber(count)} Kommentare zum Senden`,
		deleted: "Der kommentierte Text wurde gelöscht.",
		send: "Senden",
		clear: "Alle verwerfen",
		remove: "Entfernen",
		tooLarge: "Das Dokument wäre größer als 2 MiB.",
		noSession: "Kommentare gehen an den Agenten der Sitzung, in der ein Dokument liegt: Dieses liegt in keiner.",
		mayNotSend: "Du darfst dem Agenten dieser Sitzung keine Nachrichten senden.",
		tooLong: "Diese Kommentare sind zu lang, um sie auf einmal zu senden: Sende weniger.",
		cannotAdd:
			"Dieser Kommentar kann jetzt nicht hinzugefügt werden: Die zu sendenden Kommentare haben sich geändert. Sende oder verwirf sie zuerst.",
		toolsTitle: "Dokumentwerkzeuge",
		toolsNote: "Agenten schreiben Dokumente mit dir: Pläne, Berichte, Notizen.",
		toolsHidden: "Hier deaktiviert: Agenten hier und darunter erhalten keine Dokumentwerkzeuge.",
		toolRead: "Dokumente lesen",
		toolWrite: "Dokumente neu schreiben",
		toolWriteLine: "Ersetzt den ganzen Text auf einmal.",
		toolEdit: "Dokumente bearbeiten",
		toolEditLine: "Ändert Teile des Textes.",
		toolMake: "Dokumente erstellen",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
