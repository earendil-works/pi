// The message search command and its results.

import { searchPlugin } from "./plugin.ts";

/** Texts for searching readable transcripts across sessions. */
export const messages = searchPlugin.messages({
	en: {
		searchMessages: "Search messages…",
		searchMessagesFor: (query: string) => `Search messages for “${query}”`,
		messagePlaceholder: "Enter a word or phrase…",
		messageSearchIdle: "Search messages in all sessions",
		messageTooLong: (limit: number) => `Enter up to ${limit} characters.`,
		searching: "Searching…",
		messageSearchEmpty: "No matching messages.",
		searchMatches: (count: number) => (count === 1 ? "1 result" : `${count} results shown`),
		searchUnavailable: "Message search is unavailable.",
		searchRetry: "Retry",
		sessionName: "Session",
	},
});
