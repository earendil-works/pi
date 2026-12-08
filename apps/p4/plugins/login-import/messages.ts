// The login import's texts people see: the card, its rows and their places, the results.

import { loginImportPlugin } from "./plugin.ts";

/** The login import's texts, by key. */
export const messages = loginImportPlugin.messages({
	en: {
		plugin: "Login import",
		title: "Use the logins on your machines",
		why:
			"Import the API keys used in your existing Pi, whether in your shell's environment or auth.json. " +
			"Both on this device, and any machines you connected.",
		look: "Look for logins",
		looking: "Looking…",
		nothing: "No logins found.",
		unreachable: (count: number) => `${count} ${count === 1 ? "machine" : "machines"} could not be reached.`,
		fromEnv: (variable: string, machine: string) => `${variable} · ${machine}`,
		fromPi: (machine: string) => `pi 1.0 · ${machine}`,
		alsoIn: (places: string) => `Also in ${places}`,
		keyEnding: (last4: string) => `…${last4}`,
		import: "Import selected",
		imported: (count: number) => `${count} ${count === 1 ? "login" : "logins"} imported.`,
		gone: "What was found has expired: look again.",
		thisDevice: "this device",
	},
});
