// The docs plugin's texts people see: its tools kind's title in Settings.

import { docsPlugin } from "./plugin.ts";

/** The docs plugin's texts, by key. */
export const messages = docsPlugin.messages({
	en: {
		kindTitle: "Documentation tools",
		// Its tools kind's Settings (`switchesPage`): the note, what hiding it means, a row per switch.
		toolsNote: "Agents can look up documentation for Pi Roam and its plugins.",
		toolsHidden: "Disabled here: agents here and below get no docs tools.",
		toolList: "List docs and summaries",
		toolRead: "Read docs and sections",
	},
});
