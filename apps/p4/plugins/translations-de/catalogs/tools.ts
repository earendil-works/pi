// German catalog for pi.tools.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/tools";

export const catalog = {
	namespace: "pi.tools",
	locale: "de",
	messages: {
		plugin: "Programmierwerkzeuge",
		kindTitle: "Programmierwerkzeuge",
		hiddenLine: "Hier deaktiviert: Agenten hier und darunter erhalten keine Programmierwerkzeuge.",
		tickRead: "Ansehen, welche Werkzeuge aktiv sind",
		tickUse: "Aktive Werkzeuge verwenden",
		tickEdit: "Werkzeuge ein- und ausschalten",
		toolsNote: "Welche Werkzeuge die Agenten hier verwenden dürfen.",
		toolRead: "Dateien lesen",
		toolWrite: "Dateien schreiben",
		toolEdit: "Dateien bearbeiten",
		toolBash: "Befehle ausführen",
		toolBashLine: "Kann auch Dateien ändern.",
		toolsSection: "Werkzeuge",
		toolsLine: "Die Werkzeuge, mit denen die Agenten der Sitzungen hier arbeiten.",
		cardRunning: "Wird ausgeführt",
		cardRan: "Ausgeführt",
		cardSearching: "Wird gesucht",
		cardSearched: "Gesucht",
		cardReading: "Wird gelesen",
		cardRead: "Gelesen",
		cardWriting: "Wird geschrieben",
		cardWrote: "Geschrieben",
		cardEditing: "Wird bearbeitet",
		cardEdited: "Bearbeitet",
		ranCommands: (count: number) => (count === 1 ? "Einen Befehl ausgeführt" : `${count} Befehle ausgeführt`),
		readFiles: (count: number) => (count === 1 ? "Eine Datei gelesen" : `${count} Dateien gelesen`),
		wroteFiles: (count: number) => (count === 1 ? "Eine Datei geschrieben" : `${count} Dateien geschrieben`),
		editedFiles: (count: number) => (count === 1 ? "Eine Datei bearbeitet" : `${count} Dateien bearbeitet`),
		readImage: "Bild",
		readLines: (from: number, to: number) => `Zeilen ${from}–${to}`,
		readFrom: (from: number) => `Ab Zeile ${from}`,
		exitCode: (code: number) => `Exit-Code ${code}`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
