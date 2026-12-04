// The sign-in plugin's texts people see (decision 65): the providers' titles and what a sign-in link's page says.

import { defineMessages } from "@earendil-works/p4/v1";

/** The sign-in plugin's texts, by key. */
export const messages = defineMessages("sign-in", {
	en: {
		owner: "Owner link",
		invite: "Invite link",
		signingIn: "Signing in…",
		linkUsed: "This link is used up or expired.",
		yourName: "Your name",
		yourNameHint: "The name the others here see.",
		join: "Join",
	},
});
