// German catalog for pi.subagents.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/subagents";

export const catalog = {
	namespace: "pi.subagents",
	locale: "de",
	messages: {
		plugin: "Subagenten",
		kindTitle: "Subagenten",
		hiddenLine:
			"Hier deaktiviert: Agenten hier und darunter starten keine Subagenten (schon gesendete Nachrichten kommen an).",
		tickUse: "Subagenten starten und ihnen schreiben",
		listTitle: "Subagenten",
		main: "Haupt",
		idle: "Bereit",
		runningCount: (count: number) => `${count} laufend`,
		failedCount: (count: number) => `${count} fehlgeschlagen`,
		allArchived: "alle archiviert",
		summaryLabel: (title: string, counts: string) => `${title}: ${counts}`,
		closeList: "Subagenten schließen",
		filter: "Nach Name filtern",
		groupFailed: "Fehlgeschlagen",
		groupRunning: "Laufend",
		groupDone: "Fertig",
		archiveDone: "Alle archivieren",
		archived: "Archiviert",
		noArchived: "Keine archivierten Subagenten",
		forked: "Vom Hauptgespräch abgezweigt",
		thinking: "Denkt",
		compacting: "Verdichtet",
		working: "Arbeitet",
		usingTools: (names: string) => `Führt ${names} aus`,
		steps: (count: number) => (count === 1 ? "1 Schritt" : `${count} Schritte`),
		elapsed: (seconds: number) =>
			seconds < 60
				? `${seconds} s`
				: seconds < 3600
					? `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")} s`
					: `${Math.floor(seconds / 3600)} h ${String(Math.floor(seconds / 60) % 60).padStart(2, "0")} min`,
		starting: "Startet",
		answered: "Geantwortet",
		stopped: "Gestoppt",
		more: (name: string) => `Mehr zu ${name}`,
		archive: "Archivieren",
		archiveOne: (name: string) => `${name} archivieren`,
		openFullView: (name: string) => `${name} in voller Ansicht öffnen`,
		tabTitle: "Subagent",
		restore: "Wiederherstellen",
		unavailable: "Nicht verfügbar",
		switchConversation: "Gespräch wechseln…",
		backToMain: "Zurück zum Hauptgespräch",
		archiveSubagent: "Subagent archivieren",
		conversations: "Gespräche",
		mainConversation: "Hauptgespräch",
		back: "Zurück zum Hauptgespräch",
		spawned: "Subagent gestartet",
		spawning: "Starte Subagent",
		calls: (count: number) => (count === 1 ? "1 Subagenten-Aufruf" : `${count} Subagenten-Aufrufe`),
		messaged: "Geschrieben an",
		asked: "Antwort gelesen von",
		configured: "Eingestellt",
		stoppedAgent: "Gestoppt",
		archivedAgent: "Archiviert",
		called: "Subagenten-Aufruf",
		listed: "Subagenten aufgelistet",
		openAgent: (name: string) => `Verlauf von ${name} öffnen`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
