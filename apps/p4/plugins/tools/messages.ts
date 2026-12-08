// The tools plugin's texts people see (decision 65): the coding tools' title, their ticks' labels (as Share's preview
// and the management listing show them), their Settings part's switches and the file tools' cards' verbs. Imported by
// the kind and the web facet.

import { toolsPlugin } from "./plugin.ts";

/** The tools plugin's texts, by key. */
export const messages = toolsPlugin.messages({
	en: {
		kindTitle: "Coding tools",
		tickRead: "See which tools are on",
		tickUse: "Use the tools switched on",
		tickEdit: "Switch tools on and off",
		toolRead: "Read files",
		toolWrite: "Write files",
		toolEdit: "Edit files",
		toolBash: "Run commands (can also change files)",
		toolsSection: "Tools",
		toolsLine: "The tools the agents of the sessions here work with.",
		cardRead: "Read",
		cardWrite: "Wrote",
		cardEdit: "Edited",
	},
});
