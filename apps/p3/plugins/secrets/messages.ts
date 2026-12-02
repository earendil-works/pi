// The secrets plugin's user-facing failures.

import { defineMessages } from "@earendil-works/p3/v1";

/** The secrets plugin's messages. */
export const messages = defineMessages("secrets", {
	en: {
		vaultUnavailable: "The secret vault is unavailable.",
		userActionRequired: "The secret vault requires your approval or another action.",
		itemMissing: "The secret is missing from its vault.",
		accessDenied: "Pi cannot access the secret vault.",
		vaultFailed: "The secret vault could not complete the request.",
		changed: "The secret changed while it was being updated. Try again.",
		unavailable: "The secret is unavailable.",
		valueTooLarge: "This credential is too large for the selected vault.",
	},
});
