// The sign-in plugin's texts people see: the providers' titles, a sign-in link's page, a relay's sign-in page, End
// sign-ins' refusals and "Sign in another device".

import { formatTime } from "@earendil-works/pi-roam/v1";
import { signInPlugin } from "./plugin.ts";

/** When a device link stops working: its hour and minute. */
const UNTIL: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };

/** The sign-in plugin's texts, by key. */
export const messages = signInPlugin.messages({
	en: {
		owner: "Owner link",
		invite: "Invite link",
		link: "Sign-in link",
		signingIn: "Signing in…",
		linkUsed: "This link was already used or has expired. Get a new one to sign in.",
		stillSignedIn: (name: string) => `You're already signed in as ${name}.`,
		nextTime: (address: string) => `Next time, open Pi at ${address}: this browser stays signed in.`,
		continueToPi: "Continue to Pi",
		yourName: "Your name",
		yourNameHint: "Others here see this name.",
		join: "Join",
		refusedInvalid: "This link was already used or isn't a valid invite link. Ask whoever sent it for a new one.",
		refusedExpired: "This link has expired. Ask whoever sent it for a new one.",
		refusedGone: "The place this link leads to no longer exists.",
		refusedInviter: "Whoever made this link can no longer invite people here. Ask someone else for a new link.",
		refusedGroupGone: "The group this link adds you to is gone. Ask whoever sent it for a new link.",
		linkFailed: "Something went wrong. Reload the page to try again.",
		ownerNotSignedOut: "Owners can't be signed out here.",
		noAccess: (owner: string) => `You don't have access to this Pi. Ask ${owner} to share it with you.`,
		relayedSignInFailed: "Couldn't sign you in to this Pi. Reload to try again.",
		signInAnotherDevice: "Sign in another device",
		signInAnotherBrowser: "Sign in another browser on this device",
		deviceLinkHint: "A one-time link signs one more browser or device in as you. Open it there, or scan its QR code.",
		deviceLinkHere:
			"A one-time link signs one more browser on this device in as you. Other devices can't open it, since this Pi has no host name they can reach.",
		newDeviceLink: "Make a new link",
		deviceLinkOpen: (until: number) =>
			`Open this link on the other device before ${formatTime(until, UNTIL)}. It works once; a new link replaces it.`,
		deviceLinkLabel: "Sign-in link",
		deviceLinkQr: "The sign-in link as a QR code",
		deviceLinkOpenHere: (until: number) =>
			`Open this link in another browser on this device before ${formatTime(until, UNTIL)}. It works once; a new link replaces it.`,
		deviceLinkExpired: "The link expired. Make a new one.",
		copy: "Copy",
		linkNoAddress:
			"This page reaches Pi through a relay, and a sign-in link needs this Pi's own address. Add a host name under Global → Public address, or make the link on the computer Pi runs on.",
	},
});
