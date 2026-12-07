// The tools plugin's texts people see (decision 65): the coding tools' title and their ticks' labels, as Who may and
// the management listing show them. Imported by the kind and the web facet.

import { toolsPlugin } from "./plugin.ts";

/** The tools plugin's texts, by key. */
export const messages = toolsPlugin.messages({
	en: {
		kindTitle: "Coding tools",
		tickRead: "Read files",
		tickWrite: "Write files",
		tickEdit: "Edit files",
		tickBash: "Run commands (can also change files)",
	},
});
