// German catalog for pi.debug.

import { formatBytes, formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/debug";

// Module constants: `formatTime` and `formatNumber` cache their formatters per language and options object.
const MOMENT: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "medium" };
const CLOCK: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" };
const COMPACT: Intl.NumberFormatOptions = { notation: "compact", maximumFractionDigits: 1 };
const LIST = new Intl.ListFormat("de", { type: "conjunction" });
const DOLLARS: Intl.NumberFormatOptions = { style: "currency", currency: "USD", maximumFractionDigits: 4 };

/** A span of milliseconds the way the trace shows it: 840 ms, 2,4 s, 3 min 12 s. */
function duration(ms: number): string {
	if (ms < 1000) return `${formatNumber(Math.round(ms))} ms`;
	if (ms < 60_000) return `${formatNumber(Math.round(ms / 100) / 10)} s`;
	const minutes = Math.floor(ms / 60_000);
	return `${formatNumber(minutes)} min ${formatNumber(Math.round((ms % 60_000) / 1000))} s`;
}

export const catalog = {
	namespace: "pi.debug",
	locale: "de",
	messages: {
		title: "Sitzungsinfo",
		loading: "Wird geladen…",
		refresh: "Aktualisieren",
		noAccess:
			"Für die Sitzungsinfo brauchst du die Rolle Bearbeiter in dieser Sitzung, denn sie zeigt den Prompt der Agenten und alle Speicher der Sitzung.",
		conversation: "Unterhaltung",
		conversationName: (name: string, key: string) => `${name} · ${key}`,
		main: "Hauptunterhaltung",
		copy: "Kopieren",
		copied: "Kopiert",
		none: "Keine",
		yes: "Ja",
		no: "Nein",
		tabOverview: "Übersicht",
		tabTrace: "Ablauf",
		tabPrompt: "Prompt",
		tabContext: "Kontext",
		tabTasks: "Tasks",
		tabData: "Daten",
		tabs: "Bereiche der Sitzungsinfo",
		count: (n: number) => formatNumber(n),
		compact: (n: number) => formatNumber(n, COMPACT),
		bytes: (n: number) => formatBytes(n),
		dollars: (n: number) => formatNumber(n, DOLLARS),
		duration,
		moment: (at: number) => formatTime(at, MOMENT),
		clock: (at: number) => formatTime(at, CLOCK),
		estimatedTokens: (n: number) => `~${formatNumber(n, COMPACT)} Token`,
		chars: (n: number) => `${formatNumber(n)} Zeichen`,
		entry: (n: number) => `Eintrag ${formatNumber(n)}`,

		// Overview
		session: "Sitzung",
		sessionId: "Sitzungs-ID",
		mainConversation: "Hauptunterhaltung",
		model: "Modell",
		modelProvider: "Modellanbieter",
		thinking: "Denken",
		location: "Arbeitsort",
		conversations: "Unterhaltungen",
		runState: "Laufstatus",
		lastActivity: "Letzte Aktivität",
		workerProcess: "Worker-Prozess",
		pid: "Prozess-ID",
		runtime: "Laufzeitumgebung",
		uptime: "Läuft seit",
		memory: "Speicher (RSS)",
		heap: "JavaScript-Heap",
		heapOf: (used: number, total: number) => `${formatBytes(used)} von ${formatBytes(total)}`,
		storage: "Ablage",
		folder: "Ordner",
		storageNote:
			"Der private Ordner des Workers: Seine Ablage enthält die Unterhaltungen, Einträge, Dokumente und Tasks von Durable.",
		durable: "Durable",
		scheduling: "Planung",
		workToRun: "Anstehende Arbeit",
		nextWake: "Nächstes Aufwachen",
		liveTasks: "Laufende Tasks",
		submissions: "Eingereihte und platzierte Eingaben",
		usage: "Verbrauch",
		usageNote: "Die Modellaufrufe aller Unterhaltungen, fehlgeschlagene und abgebrochene eingeschlossen.",
		input: "Eingabe",
		output: "Ausgabe",
		cacheRead: "Cache gelesen",
		cacheWrite: "Cache geschrieben",
		cost: "Kosten",
		runSettings: "Laufeinstellungen",

		// Trace
		runs: "Läufe",
		modelCalls: "Modellaufrufe",
		toolCalls: "Werkzeugaufrufe",
		errors: "Fehler",
		cacheHit: "Cache-Treffer",
		contextPerRequest: "Kontext pro Anfrage",
		contextPerRequestNote:
			"Eingabe-Token jedes Modellaufrufs; der dunklere Teil wurde aus dem Cache des Anbieters gelesen.",
		contextBar: (n: number, cached: number) =>
			`${formatNumber(n, COMPACT)} Token, ${formatNumber(cached, COMPACT)} aus dem Cache`,
		earlierRun: "Vor den geladenen Einträgen begonnen",
		loadEarlier: "Frühere Einträge laden",
		noEntries: "Noch nichts hier.",
		promptChange: (set: readonly string[], removed: readonly string[], toolsAdded: number, toolsRemoved: number) => {
			const parts = [
				set.length > 0 ? `${LIST.format(set)} gesetzt` : undefined,
				removed.length > 0 ? `${LIST.format(removed)} entfernt` : undefined,
				toolsAdded > 0
					? `${formatNumber(toolsAdded)} ${toolsAdded === 1 ? "Werkzeug" : "Werkzeuge"} hinzugefügt`
					: undefined,
				toolsRemoved > 0
					? `${formatNumber(toolsRemoved)} ${toolsRemoved === 1 ? "Werkzeug" : "Werkzeuge"} entfernt`
					: undefined,
			].filter((part) => part !== undefined);
			return parts.length === 0 ? "Prompt geändert" : `Prompt geändert: ${parts.join("; ")}`;
		},
		compacted: "Kontext zusammengefasst",
		reset: "Kontext zurückgesetzt",
		otherEntry: (kind: string) => kind,
		modelCall: (model: string) => model,
		nestedNote: "Aufrufe des Skripts: ihre Dauern, nacheinander aufgereiht.",
		started: "Gestartet",
		took: "Dauer",
		stopReason: "Stoppgrund",
		respondedAs: "Geantwortet als",
		api: "API",
		reasoning: "Reasoning",
		text: "Text",
		thinkingChars: "Denken",
		calls: "Aufrufe",
		call: "Aufruf",
		outcome: "Ergebnis",
		ok: "OK",
		failed: "Fehlgeschlagen",
		unfinished: "Nicht beendet",
		arguments: "Argumente",
		role: "Rolle",
		called: "Aufgerufen",
		noResultYet: "Ausstehend",
		noResultYetNote: "Noch kein Ergebnis: läuft noch, oder der Lauf endete vor der Antwort",
		images: "Bilder",
		error: "Fehler",
		showEntry: "Eintrag anzeigen",
		hideEntry: "Eintrag ausblenden",
		task: "Task",

		// Prompt
		promptInEffect: "Geltender System-Prompt",
		promptNote:
			"Aus den pi.system-Einträgen im Kontext rekonstruiert: genau das, was das Modell bekommen hat, in seiner Reihenfolge.",
		sectionCount: (n: number) => (n === 1 ? "1 Abschnitt" : `${formatNumber(n)} Abschnitte`),
		copyPrompt: "Prompt kopieren",
		toolsInEffect: "Geltende Werkzeuge",
		toolCount: (n: number) => (n === 1 ? "1 Werkzeug" : `${formatNumber(n)} Werkzeuge`),
		renderedNothing: "Abschnitte, die gerade nichts anzeigen",
		agent: "Agent",
		workingFolder: "Arbeitsordner",
		turnLimit: "Rundenlimit",
		instructions: "Anweisungen",
		compaction: "Zusammenfassen",
		extensions: "Erweiterungen",
		offered: "Dem Modell angeboten",
		callable: "Aus Skripten aufrufbar",
		hooks: "Hooks",
		systemEntries: "Systemeinträge",

		// Context
		nextRequest: "Kontext der nächsten Anfrage",
		contextNote:
			"Größen aus den Zeichen geschätzt (etwa 4 pro Token); die Token der letzten Anfrage stammen vom Anbieter.",
		startsAt: "Beginnt bei",
		start: "Beginn der Unterhaltung",
		lastRequest: "Letzte Anfrage",
		messages: "Nachrichten",
		roleSystem: "System",
		roleUser: "Benutzer",
		roleAssistant: "Assistent",
		roleToolResult: "Werkzeugergebnisse",
		tool: "Werkzeug",
		size: "Größe",

		// Tasks
		tasksNote:
			"Die laufenden Tasks von Durable, wie sie sich ändern: die Generierung jedes Laufs, seine Werkzeugaufrufe, Zusammenfassungen, Subagenten.",
		noTasks: "Keine laufenden Tasks: Nichts läuft oder wartet.",
		state: "Status",
		background: "Hintergrund",
		aborting: "wird abgebrochen",
		scheduler: "Planer",
		blocked: (reason: string) => `Blockiert: ${reason}`,
		waitingOn: (tasks: readonly string[]) => `Wartet auf ${LIST.format(tasks)}`,
		sleepingUntil: (at: number) => `Schläft bis ${formatTime(at, CLOCK)}`,

		// Data
		documents: "Dokumente",
		record: "Datensatz der Unterhaltung",
		agentThing: "Agenten-Ding (die Zeilen des Servers)",
		entries: "Einträge",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
