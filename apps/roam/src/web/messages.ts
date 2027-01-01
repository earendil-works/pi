// The base page's own texts (everything that reaches the page is a message): what it says signed out, in a browser too
// old for it, and when no plugin fills its root. The first two have no host and the third no chrome (whose plugins
// follow the reader's language), so they read the first catalog, English.

import { defineMessages } from "@earendil-works/chord";

/** The page's messages, by key. */
export const messages = defineMessages("pi.page", {
	en: {
		signedOut: "Signed out",
		signInHere: "Open a sign-in link to use Pi here.",
		ownerLink: "On the computer Pi runs on, the command pi-roam login makes a new sign-in link.",
		signedOutIcon:
			"Add Pi to your home screen again from Safari, where you are signed in. The new icon signs itself in, and you can delete this one.",
		openSafari: "Open Pi in Safari",
		tooOld: "This browser is too old for Pi Roam",
		updateBrowser: "Open Pi Roam in a current Chrome, Safari or Firefox, or update this browser.",
		noRoot: "Pi's page couldn't load its frame",
		noRootRepair:
			"On the computer Pi runs on, pi-roam status and the server's log say what failed. Fix it, run pi-roam apply, then reload this page.",
	},
});
