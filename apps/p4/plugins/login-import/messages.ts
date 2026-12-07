// The login import's texts people see: the card, its rows and their places, the warnings, the results.

import { loginImportPlugin } from "./plugin.ts";

/** The login import's texts, by key. */
export const messages = loginImportPlugin.messages({
	en: {
		plugin: "Login import",
		title: "Use the logins on your machines",
		why:
			"Pi can look for the API keys in your shell's environment and the logins of pi 1.0, on this device and " +
			"the machines you added, and keep the ones you pick in its vault.",
		look: "Look for logins",
		looking: "Looking…",
		nothing: "No logins found.",
		unreachable: (count: number) => `${count} ${count === 1 ? "machine" : "machines"} could not be reached.`,
		apiKey: "API key",
		subscription: "Subscription",
		subscriptionWarning:
			"Importing moves this subscription to p4: pi 1.0 will be signed out of it the next time either refreshes. " +
			"To keep both, sign in to p4 separately instead.",
		hasLogin: "Pi has a login for it",
		fromEnv: (variable: string, machine: string) => `${variable} · ${machine}`,
		fromPi: (machine: string) => `pi 1.0 · ${machine}`,
		alsoIn: (places: string) => `Also in ${places}`,
		keyEnding: (last4: string) => `…${last4}`,
		import: "Import selected",
		imported: (count: number) => `${count} ${count === 1 ? "login" : "logins"} imported.`,
		gone: "What was found has expired: look again.",
		thisDevice: "this device",
		source: "Use",
	},
});
