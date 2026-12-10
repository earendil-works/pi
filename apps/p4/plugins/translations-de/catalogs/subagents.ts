// German catalog for pi.subagents.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "../../subagents/messages.ts";

export const catalog = {
	namespace: "pi.subagents",
	locale: "de",
	messages: {
		plugin: "Subagenten",
		kindTitle: "Subagenten",
		hiddenLine:
			"Hier deaktiviert: Agenten hier und darunter starten keine Subagenten (schon gesendete Nachrichten kommen an).",
		tickUse: "Subagenten starten und ihnen schreiben",
		moreRunning: (count: number) => (count === 1 ? "1 weiterer läuft" : `${count} weitere laufen`),
		subagents: (count: number) => (count === 1 ? "1 Subagent" : `${count} Subagenten`),
		archivedCount: (count: number) => `${count} archiviert`,
		listTitle: "Subagenten",
		filter: "Nach Name filtern",
		main: "Haupt",
		archived: "Archiviert",
		noArchived: "Keine archivierten Subagenten",
		forked: "Vom Hauptgespräch abgezweigt",
		thinking: "denkt",
		compacting: "verdichtet",
		working: "arbeitet",
		usingTools: (names: string) => `${names}…`,
		idle: "bereit",
		starting: "startet",
		answered: "geantwortet",
		failedWhy: (reason: string) => `fehlgeschlagen: ${reason}`,
		stopped: "gestoppt",
		more: (name: string) => `Mehr zu ${name}`,
		archive: "Archivieren",
		restore: "Wiederherstellen",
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
