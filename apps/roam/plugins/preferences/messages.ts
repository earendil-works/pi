// Messages for preference writes refused by the page or server.

import { preferencesPlugin } from "./plugin.ts";

/** The preferences plugin's texts, by key. */
export const messages = preferencesPlugin.messages({
	en: { saveFailed: "Couldn't save your preference. Try again." },
});
