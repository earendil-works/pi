// The secrets plugin's translated, non-sensitive messages for public errors.

import { defineMessages } from "@earendil-works/p4/v1";

/** Person-facing Secrets errors, by stable error meaning. */
export const messages = defineMessages("secrets", {
	en: {
		itemMissing: "The saved value is no longer available.",
		keyMissing: "The saved value can no longer be unlocked.",
		accessDenied: "You do not have access to this saved value.",
		vaultFailed: "The saved value could not be accessed. Try again.",
		changed: "The saved value changed. Try again.",
	},
});
