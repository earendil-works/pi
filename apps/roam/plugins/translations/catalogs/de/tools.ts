// German catalog for pi.tools.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/tools";

export const catalog = {
	namespace: "pi.tools",
	locale: "de",
	messages: {
		kindTitle: "Coding-Werkzeuge",
		hiddenLine: "Hier deaktiviert: Agenten hier und darunter erhalten keine Coding-Werkzeuge.",
		tickRead: "Ansehen, welche Werkzeuge aktiv sind und welche Grenzen sie haben",
		tickUse: "Aktive Werkzeuge verwenden",
		tickEdit: "Werkzeuge ein- und ausschalten und ihre Grenzen ändern",
		toolsNote:
			"Agenten lesen, schreiben und bearbeiten Dateien und führen Befehle auf dem Rechner aus, auf dem ihre Sitzung arbeitet.",
		toolRead: "Dateien lesen",
		toolWrite: "Dateien schreiben",
		toolEdit: "Dateien bearbeiten",
		toolBash: "Befehle ausführen",
		toolBashLine: "Kann auch Dateien ändern.",
		outputLimits: "Ausgabegrenzen",
		maxLines: "Zeilen",
		maxBytes: "Größe",
		limitsNote:
			"Diese Grenzen gelten beim Lesen von Dateien und für Befehle. Befehle zeigen die letzten Zeilen an und speichern die vollständige Ausgabe in einer Datei.",
		lines: (count: number) => `${formatNumber(count)} Zeilen`,
		kilobytes: (count: number) => `${formatNumber(count)} KB`,
		cardRunning: (command: string) => `${command} wird ausgeführt`,
		cardRan: (command: string) => `${command} ausgeführt`,
		cardSearching: (command: string) => `Suche mit ${command}`,
		cardSearched: (command: string) => `Mit ${command} gesucht`,
		cardReading: (file: string) => `${file} wird gelesen`,
		cardRead: (file: string) => `${file} gelesen`,
		cardWriting: (file: string) => `${file} wird geschrieben`,
		cardWrote: (file: string) => `${file} geschrieben`,
		cardEditing: (file: string) => `${file} wird bearbeitet`,
		cardEdited: (file: string) => `${file} bearbeitet`,
		cardReadingNothing: "Datei wird gelesen",
		cardReadNothing: "Datei gelesen",
		cardWritingNothing: "Datei wird geschrieben",
		cardWroteNothing: "Datei geschrieben",
		cardEditingNothing: "Datei wird bearbeitet",
		cardEditedNothing: "Datei bearbeitet",
		ranCommands: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Einen" : "einen"} Befehl ausgeführt`
				: `${formatNumber(count)} Befehle ausgeführt`,
		readFiles: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Eine" : "eine"} Datei gelesen`
				: `${formatNumber(count)} Dateien gelesen`,
		wroteFiles: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Eine" : "eine"} Datei geschrieben`
				: `${formatNumber(count)} Dateien geschrieben`,
		editedFiles: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Eine" : "eine"} Datei bearbeitet`
				: `${formatNumber(count)} Dateien bearbeitet`,
		readLines: (from: number, to: number) => `Zeilen ${from}–${to}`,
		readFrom: (from: number) => `Ab Zeile ${from}`,
		exitCode: (code: number) => `Exit-Code ${code}`,
		timedOut: "Zeit abgelaufen",
		cardAborted: "Abgebrochen",
		terminal: "Terminal",
		changes: "Änderungen",
		content: "Inhalt",
		error: "Fehler",
		copy: "Kopieren",
		openLine: (line: number) => `Zeile ${formatNumber(line)} öffnen`,
		showAllLines: (count: number) => (count === 1 ? "Alles anzeigen" : `Alle ${formatNumber(count)} Zeilen anzeigen`),
		showFirstLines: (count: number) => `Die ersten ${formatNumber(count)} Zeilen anzeigen`,
		showLastLines: (count: number) => `Die letzten ${formatNumber(count)} Zeilen anzeigen`,
		fullOutput: (path: string) => `Die ganze Ausgabe steht in ${path}`,
		noSuchFile: (path: string) => `${path} existiert nicht.`,
		noPermission: (path: string) => `Der Zugriff auf ${path} wurde verweigert.`,
		isFolder: (path: string) => `${path} ist ein Ordner, keine Datei.`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
