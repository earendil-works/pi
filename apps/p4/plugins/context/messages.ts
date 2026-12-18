// The context plugin's texts people see: the kind's Settings and the tools' steps in the transcript.

import { contextPlugin } from "./plugin.ts";

/** The context plugin's texts, by key. */
export const messages = contextPlugin.messages({
	en: {
		kindTitle: "Context tools",
		// What hiding the context tools from above means at a place (`thingPage`'s `hiddenLine`).
		hiddenLine: "Disabled here: agents here and below get no context tools.",
		tickRead: "See which context tools are on",
		tickUse: "Use the context tools switched on",
		tickEdit: "Switch context tools and change their values",
		toolsNote:
			"Agents search and read their own conversation's earlier messages, also those a compaction or handoff moved out of view, and hand off to a fresh context when you ask.",
		toolSearch: "Search earlier messages",
		toolRead: "Read earlier messages",
		toolHandoff: "Hand off to a fresh context",
		toolHandoffLine: "Only when a person asks for it.",
		searchLimit: "Search hits",
		searchLimitLine: "What a search answers when it asks for no number.",
		hits: (count: number) => (count === 1 ? "1 hit" : `${count} hits`),
		// The tools' steps in a script.
		cardSearched: "Searched conversation history",
		cardSearching: "Searching conversation history",
		cardRead: "Read conversation history",
		cardReading: "Reading conversation history",
		// The handoff's step.
		cardHandoff: "Context handoff",
		cardHandingOff: "Handing off context",
		cardHandoffTimes: (count: number) => (count === 1 ? "Context handoff" : `${count} context handoffs`),
	},
});
