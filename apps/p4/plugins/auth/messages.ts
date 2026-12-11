// The shared sign-in form's texts and the refusals a person can cause.

import { authPlugin } from "./plugin.ts";

/** Auth's texts, by key. */
export const messages = authPlugin.messages({
	en: {
		// The sign-in form.
		method: "How to sign in",
		openProvider: (provider: string) => `Open ${provider} to sign in`,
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
		noSignIn: "This provider has no sign-in here.",
		// Why a sign-in ended.
		failed: "The sign-in failed.",
		// A flow's own words for why it failed (pi-ai's: "That code was wrong.").
		failedWith: (why: string) => why,
		expired: "The sign-in took too long.",
		stopped: "The sign-in was interrupted. Start it again.",
		noAttempt: "That sign-in is not yours, was used, or ran out. Sign in again.",
	},
});
