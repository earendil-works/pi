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
		// pi-ai's questions, choices and notes in the person's words (`pi-ai-texts.ts`).
		chooseMethod: "How do you want to sign in?",
		withBrowser: "Sign in with your browser",
		pasteCode: "Paste a code instead",
		codeElsewhere: "Use a code on another device",
		enterpriseAddress: "Your GitHub Enterprise address. Leave it empty for github.com.",
		pasteProviderCode: (provider: string) => `Paste the code ${provider} shows after you sign in.`,
		pasteAddress: "If your browser ends on a page that doesn't open, copy its address and paste it here.",
		copyProviderCode: (provider: string) => `Sign in there, then copy the code ${provider} shows.`,
		signInThere: (provider: string) => `Sign in on ${provider}'s page.`,
		finishing: "Finishing the sign-in…",
		waitingForYou: "Waiting for you to sign in…",
		enablingModels: "Turning on your models…",
		enablingAccess: (provider: string) => `Turning on API access at ${provider}…`,
		// Why a sign-in ended.
		failed: "The sign-in failed.",
		// A flow's own words for why it failed, as the server sends them; the form says them in the person's words
		// (`pi-ai-texts.ts`), these words kept as the detail of a failure it doesn't know.
		failedWith: (why: string) => why,
		// pi-ai's failures in the person's words (`pi-ai-texts.ts`).
		olderCode: (provider: string) =>
			`That code belongs to an older sign-in. Open ${provider} again and paste the new code.`,
		noCode: (provider: string) => `There was no code in what you pasted. Paste the code ${provider} shows.`,
		wholeAddress: "Paste the whole address your browser ended on.",
		otherAddress: "That address is from another page. Paste the address your browser ended on after signing in.",
		portTaken: (provider: string) =>
			`Another sign-in to ${provider} is still waiting on this machine. Finish or cancel it, then try again.`,
		notEnterprise:
			"That isn't a GitHub Enterprise address. Try again with an address like company.ghe.com, or leave it empty.",
		codeRanOut: "The code ran out before you signed in. Try again for a new code.",
		clockDrift: (provider: string) =>
			`The code ran out before ${provider} confirmed the sign-in. Check this machine's clock, then try again.`,
		declined: (provider: string) => `The sign-in was declined at ${provider}. Try again to sign in.`,
		cancelled: "The sign-in was cancelled.",
		slowAnswer: (provider: string) => `${provider} took too long to answer. Try again.`,
		noReturn: (provider: string) => `The sign-in didn't come back from ${provider}. Try again.`,
		noCodeSignIn: (provider: string) =>
			`${provider} doesn't offer sign-in with a code here. Sign in with your browser instead.`,
		noApiKey: (provider: string) =>
			`${provider} gave Pi no API key. Finish setting up your account there, then try again.`,
		notAccepted: (provider: string) => `${provider} didn't accept the sign-in. Try again.`,
		notCompleted: (provider: string) => `${provider} didn't complete the sign-in. Try again.`,
		notStarted: (provider: string) => `${provider} couldn't start or finish the sign-in. Try again later.`,
		refused: (provider: string) => `${provider} refused the sign-in.`,
		notUnderstood: (provider: string) => `${provider} answered in a way Pi doesn't understand. Try again later.`,
		unreachable: (provider: string) =>
			`Pi couldn't reach ${provider}. Check this machine's connection, then try again.`,
		expired: "The sign-in took too long.",
		stopped: "The sign-in was interrupted. Start it again.",
		noAttempt: "That sign-in is not yours, was used, or ran out. Sign in again.",
	},
});
