// The login import's texts people see: the card, its rows and their places, the results.

import { loginImportPlugin } from "./plugin.ts";

/** The login import's texts, by key. */
export const messages = loginImportPlugin.messages({
	en: {
		plugin: "Login import",
		title: "Use your existing logins",
		why: "Import the API keys your existing Pi uses: from your shell's environment, followed as the variable changes, or copied from auth.json.",
		look: "Look for logins",
		looking: "Looking…",
		nothing: "No logins found.",
		apiKey: "API key",
		/** A key in an environment variable: named by the variable (it may hold any long-lived token, not only a key). */
		fromVariable: (variable: string) => `From ${variable}`,
		follows: "Follows the variable: a change in your shell's environment updates the login.",
		copy: "A copy: a later change to auth.json doesn't change the login.",
		fromPi: "Pi's auth.json",
		alsoIn: (places: string) => `Also in ${places}`,
		keyEnding: (last4: string) => `…${last4}`,
		import: "Import selected",
		imported: (count: number) => `${count} ${count === 1 ? "login" : "logins"} imported.`,
		gone: "What was found is used: look again.",
	},
});
