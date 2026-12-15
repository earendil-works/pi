// The login import's texts people see: its button and sheet, its rows and their places, the results.

import { loginImportPlugin } from "./plugin.ts";

/** The login import's texts, by key. */
export const messages = loginImportPlugin.messages({
	en: {
		plugin: "Login import",
		title: "Use existing API keys",
		why: "Finds API keys your other tools already use on this machine, in your shell or terminal pi. They keep working there. Subscriptions aren't imported.",
		look: "Look for keys",
		looking: "Looking…",
		nothing: "No logins found.",
		apiKey: "API key",
		/** A key in an environment variable: named by the variable (it may hold any long-lived token, not only a key). */
		fromVariable: (variable: string) => `From ${variable}`,
		follows: "Follows the variable",
		copy: "A copy",
		/** A key only in the environment Pi was started with, which no login shell has: imported as a copy. */
		serverCopy: "A copy: not in your shell",
		/** A variable of the environment Pi was started with ("OPENAI_API_KEY in Pi's environment"). */
		inServer: (variable: string) => `${variable} in Pi's environment`,
		fromPi: "terminal pi's auth.json",
		alsoIn: (places: string) => `Also in ${places}`,
		keyEnding: (last4: string) => `…${last4}`,
		import: "Import selected",
		imported: (count: number) => `${count} ${count === 1 ? "login" : "logins"} imported.`,
		gone: "These were used already. Look again.",
	},
});
