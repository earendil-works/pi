// The prompt plugin's texts people see: the plugin's and the kinds' titles, the ticks' labels and the Settings parts'
// texts. Imported by the kinds and the web facet.

import { promptPlugin } from "./plugin.ts";

/** The prompt plugin's texts, by key. */
export const messages = promptPlugin.messages({
	en: {
		plugin: "Prompt",
		kindTitle: "Instructions",
		// What hiding the AGENTS.md files from above means at a place (`thingPage`'s `hiddenLine`).
		agentsFilesHidden: "Hidden here: no AGENTS.md files are read here and below.",
		tickRead: "Read",
		tickEdit: "Edit",
		text: "Instructions for the agents here",
		empty: "No instructions yet.",
		saving: "Saving…",
		saved: "Saved",
		agentsFilesTitle: "AGENTS.md files",
		agentsFilesNote: "Adds AGENTS.md files to the agent's prompt.",
		serverGlobal: "This Pi's machine (global)",
		machineGlobal: "The session's machine (global)",
		workingFolder: "From the working folder up",
		instructionsSection: "Instructions",
		instructionsLine: "What the agents here are told, the ones from above first.",
		agentsFilesSection: "AGENTS.md files",
		agentsFilesLine: "Which AGENTS.md files the agents here read.",
	},
});
