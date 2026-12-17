// The docs plugin's texts people see: its tools kind's title in Settings.

import { docsPlugin } from "./plugin.ts";

/** The docs plugin's texts, by key. */
export const messages = docsPlugin.messages({
	en: {
		kindTitle: "Docs",
	},
});
