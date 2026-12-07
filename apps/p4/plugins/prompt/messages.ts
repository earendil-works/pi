// The prompt plugin's texts people see: the plugin's and the kinds' titles, the ticks' labels as Who may shows them,
// and the Settings parts' texts. Imported by the kinds and the web facet.

import { promptPlugin } from "./plugin.ts";

/** The prompt plugin's texts, by key. */
export const messages = promptPlugin.messages({
	en: {
		plugin: "Prompt",
		kindTitle: "Instructions",
		tickRead: "Read",
		tickEdit: "Edit",
		text: "Instructions for the agents here",
		empty: "No instructions yet.",
		save: "Save",
		agentsFilesTitle: "AGENTS.md files",
		next: "Next",
		agentsFilesNote: "Adds AGENTS.md files to the agent's prompt.",
		serverGlobal: "Global AGENTS.md on this Pi's machine",
		machineGlobal: "Global AGENTS.md on the session's machine (when it's another machine)",
		workingFolder: "AGENTS.md files from the working folder up",
	},
});
