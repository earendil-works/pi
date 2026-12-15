// The history tools' labels in a script's steps.

import { searchPlugin } from "./plugin.ts";

/** The search plugin's texts, by key. */
export const messages = searchPlugin.messages({
	en: {
		cardSearched: "Searched conversation history",
		cardSearching: "Searching conversation history",
		cardRead: "Read conversation history",
		cardReading: "Reading conversation history",
	},
});
