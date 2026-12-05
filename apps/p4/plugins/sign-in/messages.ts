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
		refusedInvalid: "This link is used up or isn't a valid invite link.",
		refusedExpired: "This link has expired. Ask whoever sent it for a new one.",
		refusedGone: "The place this link leads to is gone.",
		refusedInviter: "Whoever made this link can no longer invite people here. Ask someone there for a new link.",
		refusedGuestsOut:
			"Guests have been taken out of this place, so guest links don't work right now. " +
			"Ask whoever sent it to put Guests back.",
		refusedGroupGone: "The group this link adds you to is gone. Ask whoever sent it for a new link.",
		linkFailed: "Something went wrong. Reload the page to try again.",
	},
});
