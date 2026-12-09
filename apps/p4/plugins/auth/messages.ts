// The texts of a person's external sign-in and refusals.

import { authPlugin } from "./plugin.ts";

export const messages = authPlugin.messages({
	en: {
		// The sign-in form.
		method: "How to sign in",
		openProvider: (service: string) => `Open ${service} to sign in`,
		deviceCode: "Your code",
		copy: "Copy",
		copied: "Copied",
		submit: "Continue",
		show: "Show",
		hide: "Hide",
		working: "Signing in…",
		done: "Signed in",
		tryAgain: "Try again",
		cancel: "Cancel",
		noSignIn: "This service has no sign-in here.",
		// Why a sign-in ended.
		failed: "The sign-in failed.",
		expired: "The sign-in took too long.",
		stopped: "The sign-in was interrupted. Start it again.",
		noAttempt: "That sign-in is not yours, was used, or ran out. Sign in again.",
		otherFlow: "That sign-in was for another service.",
	},
});
