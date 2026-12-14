// The secrets plugin's translated, non-sensitive texts: its public errors, the owner's recovery key in Settings, and
// the restored Pi's ask for it on Home.

import { secretsPlugin } from "./plugin.ts";

/** Person-facing Secrets texts: errors by stable error meaning, then the recovery key's. */
export const messages = secretsPlugin.messages({
	en: {
		itemMissing: "The saved value is no longer available.",
		itemUnreadable: "The saved value can no longer be read.",
		keyMissing: "The saved value can no longer be unlocked.",
		accessDenied: "You do not have access to this saved value.",
		vaultFailed: "The saved value could not be accessed. Try again.",
		recoveryKeyWrong: "That is not this Pi's recovery key. Check it and try again.",
		noRecoveryKey: "This Pi's logins are kept in a vault with its own key: there is no recovery key to show.",
		notAsked: "No restore is waiting for a recovery key.",
		recoveryKey: "Recovery key",
		recoveryKeyShow: "Show",
		recoveryKeyWhy:
			"Your logins are encrypted with this key, which is never in a backup. Keep it somewhere safe: restoring this Pi on another machine needs it to bring your logins back.",
		recoveryKeyCopy: "Copy",
		recoveryKeyCopied: "Copied",
		restoreKeyTitle: "Bring your logins back",
		restoreKeyWhy: "Paste your recovery key to keep this Pi's logins.",
		restoreKeyPartly:
			"That key brought some logins back. The rest are in the vault used before: paste its recovery key too.",
		restoreKeyField: "Recovery key",
		restoreKeyUse: "Restore logins",
		restoreKeyWithout: "I don't have it",
		withoutKeyTitle: "Go on without the recovery key?",
		withoutKeyText: "This Pi's old logins are dropped: you sign in to each again.",
		withoutKeyPartlyText: "The logins in the vault used before stay locked: you sign in to each again.",
		withoutKeyAct: "Drop old logins",
	},
});
