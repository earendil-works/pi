// German catalog for pi.markdown-documents.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/markdown-documents";

export const catalog = {
	namespace: "pi.markdown-documents",
	locale: "de",
	messages: {
		plugin: "Dokumente",
		kindTitle: "Dokument",
		tickRead: "Lesen",
		tickWrite: "Schreiben",
		view: "Dokument",
		version: (version: number) => `Version ${version}`,
		newest: "Neueste",
		edit: "Bearbeiten",
		save: "Speichern",
		cancel: "Abbrechen",
		source: "Markdown",
		empty: "Dieses Dokument ist leer.",
		unsaved: "Dieser Entwurf kann auf diesem Gerät nicht gespeichert werden.",
		comment: "Kommentieren",
		commentLabel: "Dein Kommentar",
		add: "Hinzufügen",
		comments: (count: number) => (count === 1 ? "1 Kommentar zum Senden" : `${count} Kommentare zum Senden`),
		otherVersion: (count: number, version: number) =>
			`${count === 1 ? "1 Kommentar" : `${count} Kommentare`} zu Version ${version}: sende oder verwirf sie, um eine andere zu kommentieren.`,
		send: "Senden",
		clear: "Verwerfen",
		remove: "Entfernen",
		noVersion: "Diese Version des Dokuments gibt es nicht.",
		notNewest: "Das Dokument hat sich inzwischen geändert: Es gibt eine neuere Version.",
		editNotFound: "Der Text einer Ersetzung steht nicht im Dokument.",
		editNotUnique: "Der Text einer Ersetzung steht mehr als einmal im Dokument.",
		tooLarge: "Das Dokument wäre größer als 2 MiB.",
		outsideText: "Die Stelle eines Kommentars liegt außerhalb des Dokumenttexts.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
