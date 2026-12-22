// The context plugin's texts people see: the kind's Settings and the tools' steps in the transcript.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { contextPlugin } from "./plugin.ts";

/** The context plugin's texts, by key. */
export const messages = contextPlugin.messages({
	en: {
		kindTitle: "Context tools",
		// What hiding the context tools from above means at a place (`thingPage`'s `hiddenLine`).
		hiddenLine: "Disabled here: agents here and below get no context tools.",
		tickRead: "See which context tools are on",
		tickUse: "Use the context tools switched on",
		tickEdit: "Turn context tools on or off and change their values",
		toolsNote:
			"Agents can search and read earlier messages in their own conversation, even after compaction or a handoff.",
		toolSearch: "Search earlier messages",
		toolRead: "Read earlier messages",
		toolHandoff: "Hand off to a fresh context",
		toolHandoffLine: "Only when a person asks for it.",
		searchLimit: "Default search limit",
		searchLimitLine: "Agents can request a different limit for each search.",
		hits: (count: number) => (count === 1 ? "1 result" : `${count} results`),
		// The tools' steps in a script.
		cardSearched: "Searched conversation history",
		cardSearching: "Searching conversation history",
		cardRead: "Read conversation history",
		cardReading: "Reading conversation history",
		// The handoff's step.
		cardHandoff: "Context handoff",
		cardHandingOff: "Handing off context",
		// The handoffs' part of a run's summary, first or later among its parts.
		cardHandoffTimes: (count: number, place: "first" | "later") =>
			count === 1
				? `${place === "first" ? "Context" : "context"} handoff`
				: `${formatNumber(count)} context handoffs`,
	},
});
