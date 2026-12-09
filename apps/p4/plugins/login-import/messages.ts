// The login import's texts people see: the card, its rows and their places, the results.

import { loginImportPlugin } from "./plugin.ts";

/** The login import's texts, by key. */
export const messages = loginImportPlugin.messages({
	en: {
		plugin: "Login import",
		title: "Use your existing logins",
		why: "Import the API keys and subscriptions used in your existing Pi, whether in your shell's environment or auth.json.",
		look: "Look for logins",
		looking: "Looking…",
		nothing: "No logins found.",
		apiKey: "API key",
		subscription: "Subscription",
		subscriptionWarning:
			"Importing moves this subscription here: your existing Pi will be signed out of it the next time either " +
			"refreshes. To keep both, sign in here separately instead.",
		fromPi: "Pi's auth.json",
		alsoIn: (places: string) => `Also in ${places}`,
		keyEnding: (last4: string) => `…${last4}`,
		import: "Import selected",
		imported: (count: number) => `${count} ${count === 1 ? "login" : "logins"} imported.`,
		gone: "What was found is used: look again.",
	},
});
