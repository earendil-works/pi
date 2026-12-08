// The secrets plugin's translated, non-sensitive messages for public errors.

import { secretsPlugin } from "./plugin.ts";

/** Person-facing Secrets errors, by stable error meaning. */
export const messages = secretsPlugin.messages({
	en: {
		itemMissing: "The saved value is no longer available.",
		itemUnreadable: "The saved value can no longer be read.",
		keyMissing: "The saved value can no longer be unlocked.",
		accessDenied: "You do not have access to this saved value.",
		vaultFailed: "The saved value could not be accessed. Try again.",
	},
});
