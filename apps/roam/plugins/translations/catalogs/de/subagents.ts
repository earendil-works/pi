// German catalog for pi.subagents.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/subagents";

const COUNTS = new Intl.ListFormat("de", { type: "unit" });

export const catalog = {
	namespace: "pi.subagents",
	locale: "de",
	messages: {
		kindTitle: "Subagentenwerkzeuge",
		hiddenLine:
			"Hier deaktiviert: Agenten hier und darunter starten keine Subagenten (bereits gesendete Nachrichten kommen trotzdem an).",
		tickRead: "Ansehen, welche Schalter aktiv sind",
		tickUse: "Subagenten starten und ihnen schreiben",
		tickEdit: "Die Schalter ein- und ausschalten",
		toolsNote: "Agenten übertragen Teilaufgaben an Subagenten und erhalten deren Berichte.",
		switchLabel: "Subagenten starten und ihnen schreiben",
		listTitle: "Subagenten",
		runningCount: (count: number) => `${formatNumber(count)} laufend`,
		failedCount: (count: number) => `${formatNumber(count)} fehlgeschlagen`,
		allCount: (count: number) => formatNumber(count),
		summaryLabel: (title: string, counts: readonly string[]) => `${title}: ${COUNTS.format(counts)}`,
		filter: "Nach Name filtern",
		groupFailed: "Fehlgeschlagen",
		failedOther: "Ohne Antwort beendet",
		groupRunning: "Laufend",
		groupDone: "Fertig",
		archiveDone: "Alle archivieren",
		archived: "Archiviert",
		noArchived: "Keine archivierten Subagenten",
		forked: "Von der Hauptunterhaltung abgezweigt",
		working: "Arbeitet",
		elapsed: (seconds: number) =>
			seconds < 60
				? `${seconds} s`
				: seconds < 3600
					? `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")} s`
					: `${Math.floor(seconds / 3600)} h ${String(Math.floor(seconds / 60) % 60).padStart(2, "0")} min`,
		archiveOne: (name: string) => `${name} archivieren`,
		tabTitle: "Subagent",
		restoreOne: (name: string) => `${name} wiederherstellen`,
		unavailable: "Nicht verfügbar",
		spawned: (name: string) => `Subagent ${name} gestartet`,
		spawnedUnnamed: "Einen Subagenten gestartet",
		spawning: (name: string) => `Startet Subagent ${name}`,
		spawningUnnamed: "Startet einen Subagenten",
		itemStarted: "Gestartet",
		calls: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Einen" : "einen"} Subagenten aufgerufen`
				: `Subagenten ${formatNumber(count)}-mal aufgerufen`,
		messaged: (name: string) => `An ${name} geschrieben`,
		messagedUnnamed: "An einen Subagenten geschrieben",
		readAnswer: (name: string) => `Antwort von ${name} gelesen`,
		readAnswerUnnamed: "Antwort eines Subagenten gelesen",
		updated: (name: string) => `${name} aktualisiert`,
		updatedUnnamed: "Einen Subagenten aktualisiert",
		stoppedAgent: (name: string) => `${name} gestoppt`,
		stoppedUnnamed: "Einen Subagenten gestoppt",
		archivedAgent: (name: string) => `${name} archiviert`,
		archivedUnnamed: "Einen Subagenten archiviert",
		called: "Subagenten-Aufruf",
		listed: "Subagenten aufgelistet",
		openSubagent: "Subagent öffnen…",
		openAgent: (name: string) => `Unterhaltung von ${name} öffnen`,
		listNames: (names: readonly string[]) =>
			new Intl.ListFormat("de", { style: "long", type: "conjunction" }).format(names),
		groupWorking: (names: string) => `${names} arbeiten`,
		groupFinished: (names: string) => `${names} fertig`,
		startedWorking: (name: string) => `${name} hat die Arbeit aufgenommen`,
		finishedAgent: (name: string) => `${name} fertig`,
		failedAgent: (name: string) => `${name} fehlgeschlagen`,
		agentStopped: (name: string) => `${name} gestoppt`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
