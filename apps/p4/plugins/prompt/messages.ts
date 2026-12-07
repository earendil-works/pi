// The prompt plugin's texts people see: the plugin's and the kind's titles, the ticks' labels as Who may shows them,
// and the Settings part's texts. Imported by the kind and the web facet.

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
	},
});
