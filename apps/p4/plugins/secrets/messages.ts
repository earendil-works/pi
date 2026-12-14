// The secrets plugin's translated, non-sensitive texts: its public errors and the owner's recovery key in Settings.

import { secretsPlugin } from "./plugin.ts";

/** Person-facing Secrets texts: errors by stable error meaning, then the recovery key's. */
export const messages = secretsPlugin.messages({
	en: {
		itemMissing: "The saved value is no longer available.",
		itemUnreadable: "The saved value can no longer be read.",
		keyMissing: "The saved value can no longer be unlocked.",
		accessDenied: "You do not have access to this saved value.",
		vaultFailed: "The saved value could not be accessed. Try again.",
		recoveryKeyWrong: "That key doesn't open this backup's logins.",
		noRecoveryKey: "This Pi's logins are kept in a vault with its own key: there is no recovery key to show.",
		recoveryKey: "Recovery key",
		recoveryKeyShow: "Show",
		recoveryKeyWhy:
			"Your logins are encrypted with this key, which is never in a backup. Keep it somewhere safe: restoring this Pi on another machine needs it to bring your logins back.",
		recoveryKeyCopy: "Copy",
		recoveryKeyCopied: "Copied",
	},
});
