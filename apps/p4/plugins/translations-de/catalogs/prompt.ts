// German catalog for pi.prompt.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "../../prompt/messages.ts";

export const catalog = {
	namespace: "pi.prompt",
	locale: "de",
	messages: {
		plugin: "Prompt",
		kindTitle: "Anweisungen",
		agentsFilesHidden: "Hier ausgeblendet: Hier und darunter werden keine AGENTS.md-Dateien gelesen.",
		tickRead: "Lesen",
		tickEdit: "Bearbeiten",
		text: "Anweisungen für die Agenten hier",
		empty: "Noch keine Anweisungen.",
		saving: "Wird gespeichert…",
		saved: "Gespeichert",
		agentsFilesTitle: "AGENTS.md-Dateien",
		agentsFilesNote: "Fügt AGENTS.md-Dateien zum Prompt des Agenten hinzu.",
		serverGlobal: "Der Rechner dieses Pi (global)",
		machineGlobal: "Der Rechner der Sitzung (global)",
		workingFolder: "Vom Arbeitsordner aufwärts",
		instructionsSection: "Anweisungen",
		instructionsLine: "Was den Agenten hier mitgeteilt wird, die Anweisungen von oben zuerst.",
		agentsFilesSection: "AGENTS.md-Dateien",
		agentsFilesLine: "Welche AGENTS.md-Dateien die Agenten hier lesen.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
