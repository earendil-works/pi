// The sign-in plugin's texts people see: the providers' titles, a sign-in link's page, a relay's sign-in page, End
// sign-ins' refusals, "Sign in another device" and Pi on an iPhone's home screen.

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
		signInAnotherDevice: "Sign in another device",
		signInAnotherBrowser: "Sign in another browser on this device",
		deviceLinkHint: "A one-time link signs one more browser or device in as you. Open it there, or scan its QR code.",
		deviceLinkHere:
			"A one-time link signs one more browser in as you, on this device only: this Pi has no host name other devices reach.",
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
			"A sign-in link needs this Pi's own address, and this page comes through a relay. Give the Pi a public address, or make the link where Pi runs.",
		linkNotHere: "You can't make a sign-in link here. Open Pi in a browser and make it there.",
		// Pi on an iPhone's home screen: the provider's title, the button on Pi's page, the page with the steps and the one
		// that signs a new icon in (`home-screen-page.ts`). Apple's own words for its buttons, in each language.
		homeScreen: "Home screen",
		homeTitle: "Add Pi to your home screen",
		homeText:
			"Pi gets its own icon and opens without the browser around it. The first time you open it, it signs itself in as you.",
		homeShow: "Show me how",
		homeShare: "Tap Share (behind •••, on iOS 27 behind ≡ in the address bar), then View More, if it is there.",
		homeAdd: "Tap Add to Home Screen. You may have to scroll down.",
		homeConfirm: "Leave Open as Web App on and tap Add.",
		homeOpenSoon: "Then open Pi from its new icon within a day, so it can sign itself in.",
		homeOpenOnceMore: "Then open Pi from its new icon. It asks you to sign in once more.",
		homeOldIcon: "If an older Pi icon asks you to sign in, you can delete it.",
		homeSignInFirst: "Sign in to Pi in this browser first",
		homeSignInFirstText:
			"Where you are signed in to Pi, open Your settings, Sign in another device, and open that link here. Then add Pi to your home screen.",
		homeSignInFirstOwner: "On the computer Pi runs on, the command pi-roam login makes such a link too.",
		homeElsewhere: "Open this page on an iPhone or iPad",
		homeElsewhereText: "It adds Pi to the home screen there.",
		homeFailed: "Pi didn't answer",
		tryAgain: "Try again",
	},
});
