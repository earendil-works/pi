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
		otherWay: "Sign in another way",
		cancel: "Cancel",
		noSignIn: "This provider has no sign-in here.",
		// pi-ai's questions, choices and notes in the person's words (`pi-ai-texts.ts`).
		chooseMethod: "How do you want to sign in?",
		withBrowser: "Sign in with your browser",
		pasteCode: "Paste a code instead",
		codeElsewhere: "Use a code on another device",
		enterpriseAddress: "Your GitHub Enterprise address. Leave it empty for github.com.",
		pasteProviderCode: (provider: string) => `Sign in there, then paste the code ${provider} shows.`,
		pasteAddress: "If your browser ends on a page that doesn't open, copy its address and paste it here.",
		finishing: "Finishing the sign-in…",
		waitingForYou: "Waiting for you to sign in…",
		enablingModels: "Turning on your models…",
		enablingAccess: (provider: string) => `Turning on API access at ${provider}…`,
		// Why a sign-in ended.
		failed: "The sign-in failed.",
		// A flow's own words for why it failed, as the server sends them (pi-ai's only as far as `publicText` passes
		// them); the form says pi-ai's in the person's words (`pi-ai-texts.ts`).
		failedWith: (why: string) => why,
		// pi-ai's failures in the person's words (`pi-ai-texts.ts`).
		olderCode: "That code belongs to an older sign-in. Try again, then paste the new code.",
		olderAddress: "That address belongs to an older sign-in. Try again, then paste the address your browser ends on.",
		noCode: (provider: string) => `There was no code in what you pasted. Paste the code ${provider} shows.`,
		noCodeInAddress: (provider: string) =>
			`That address holds no code from ${provider}. Paste the whole address your browser ended on after signing in.`,
		wholeAddress: "Paste the whole address your browser ended on.",
		otherAddress: "That address is from another page. Paste the address your browser ended on after signing in.",
		portTaken: (provider: string) =>
			`Another sign-in to ${provider} is still waiting on this Pi. Finish or cancel it, then try again.`,
		notEnterprise:
			"That isn't a GitHub Enterprise address. Try again with an address like company.ghe.com, or leave it empty.",
		codeRanOut: "The code ran out before you signed in. Try again for a new code.",
		clockDrift: (provider: string) =>
			`The code ran out before ${provider} confirmed the sign-in. Check this Pi's clock, then try again.`,
		declined: (provider: string) => `The sign-in to ${provider} was declined. Try again to sign in.`,
		cancelled: "The sign-in was cancelled.",
		slowAnswer: (provider: string) => `${provider} took too long to answer. Try again.`,
		noReturn: (provider: string) => `The sign-in to ${provider} didn't come back. Try again.`,
		noCodeSignIn: (provider: string) =>
			`${provider} doesn't offer sign-in with a code here. Sign in with your browser instead.`,
		noApiKey: (provider: string) =>
			`${provider} gave Pi no API key. Finish setting up your account there, then try again.`,
		notAccepted: (provider: string) => `${provider} didn't accept the sign-in. Try again.`,
		notCompleted: (provider: string) => `${provider} didn't complete the sign-in. Try again.`,
		refused: (provider: string) => `${provider} refused the sign-in.`,
		notUnderstood: (provider: string) => `${provider} answered in a way Pi doesn't understand. Try again later.`,
		unreachable: (provider: string) => `Pi couldn't reach ${provider}. Check this Pi's connection, then try again.`,
		expired: "The sign-in took too long.",
		stopped: "The sign-in was interrupted. Start it again.",
		noAttempt: "That sign-in is not yours, was used, or ran out. Sign in again.",
	},
});
