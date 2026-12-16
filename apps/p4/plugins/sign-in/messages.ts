// The sign-in plugin's texts people see: the providers' titles, a sign-in link's page, a relay's sign-in page and End
// sign-ins' refusals.

import { signInPlugin } from "./plugin.ts";

/** The sign-in plugin's texts, by key. */
export const messages = signInPlugin.messages({
	en: {
		owner: "Owner link",
		invite: "Invite link",
		signingIn: "Signing in…",
		linkUsed: "This link is used up or expired.",
		stillSignedIn: (name: string) => `You're already signed in as ${name}.`,
		nextTime: (address: string) => `Next time, open Pi at ${address}: this browser stays signed in.`,
		continueToPi: "Continue to Pi",
		yourName: "Your name",
		yourNameHint: "The name the others here see.",
		join: "Join",
		refusedInvalid: "This link is used up or isn't a valid invite link.",
		refusedExpired: "This link has expired. Ask whoever sent it for a new one.",
		refusedGone: "The place this link leads to is gone.",
		refusedInviter: "Whoever made this link can no longer invite people here. Ask someone there for a new link.",
		refusedGroupGone: "The group this link adds you to is gone. Ask whoever sent it for a new link.",
		linkFailed: "Something went wrong. Reload the page to try again.",
		ownerNotSignedOut: "Owners can't be signed out here.",
		noAccess: (owner: string) => `You don't have access to this Pi. Ask ${owner} to share it with you.`,
		relayedSignInFailed: "Couldn't sign you in to this Pi. Reload to try again.",
	},
});
