// The docs plugin's texts people see: its tools kind's title in Settings.

import { docsPlugin } from "./plugin.ts";

/** The docs plugin's texts, by key. */
export const messages = docsPlugin.messages({
	en: {
		kindTitle: "Docs",
		// Its tools kind's Settings (`switchesPage`): the note, what hiding it means, a row per switch.
		toolsNote:
			"Agents read Pi Roam's documentation and every plugin's, to learn how Pi Roam works and how to build plugins.",
		toolsHidden: "Disabled here: agents here and below get no docs tools.",
		toolList: "List docs",
		toolRead: "Read docs",
	},
});
