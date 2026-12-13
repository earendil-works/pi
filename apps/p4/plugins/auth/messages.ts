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
		noSignIn: "You can't sign in to this provider here.",
		// The press, and "Doesn't work?" under a sign-in waiting in the browser.
		signIn: "Sign in",
		doesntWork: "Doesn't work?",
		pasteEndedOn: "Paste the address you ended up on",
		// The paste as a step of its own, where the browser can't come back to the flow's address (`address`, its host).
		pasteReturn: (address: string) =>
			`After signing in, your browser shows a page that can't load (${address}). Copy that page's address and paste it here.`,
		startFailed: "Signing in couldn't start. Try again.",
		// pi-ai's questions, choices and notes in the person's words (`pi-ai-texts.ts`).
		chooseMethod: "How do you want to sign in?",
		withBrowser: "Sign in with your browser",
		pasteCode: "Paste a code instead",
		codeElsewhere: "Use a code on another device",
		enterpriseAddress: "Your GitHub Enterprise address. Leave it empty for github.com.",
		pasteProviderCode: (provider: string) => `Sign in there, then paste the code ${provider} shows.`,
		pasteAddress: "If your browser ends on a page that doesn't open, copy its address and paste it here.",
		finishing: "Finishing signing in…",
		waitingForYou: "Waiting for you to sign in…",
		enablingModels: "Turning on your models…",
		enablingAccess: (provider: string) => `Turning on API access at ${provider}…`,
		// Why signing in ended.
		failed: "Signing in failed.",
		failedTo: (provider: string) => `Signing in to ${provider} failed.`,
		// A flow's own words for why it failed (`failures: "own"`), as it wrote them.
		failedWith: (why: string) => why,
		// pi-ai's failure as far as the server passes it (`publicText`; "" for none of it): the form says it in the
		// person's words (`pi-ai-texts.ts`).
		failedPiAi: (why: string) => why,
		// pi-ai's failures in the person's words (`pi-ai-texts.ts`).
		olderCode: "That code is from an earlier attempt to sign in. Try again, then paste the new code.",
		olderAddress:
			"That address is from an earlier attempt to sign in. Try again, then paste the address your browser ends on.",
		noCode: (provider: string) => `There was no code in what you pasted. Paste the code ${provider} shows.`,
		noCodeInAddress: (provider: string) =>
			`That address holds no code from ${provider}. Paste the whole address your browser ended on after signing in.`,
		wholeAddress: "Paste the whole address your browser ended on.",
		otherAddress: "That address is from another page. Paste the address your browser ended on after signing in.",
		portTaken: (provider: string) =>
			`Another attempt to sign in to ${provider} is still waiting on this Pi. Finish or cancel it, then try again.`,
		notEnterprise:
			"That isn't a GitHub Enterprise address. Try again with an address like company.ghe.com, or leave it empty.",
		codeRanOut: "The code ran out before you signed in. Try again for a new code.",
		clockDrift: (provider: string) =>
			`The code ran out before ${provider} confirmed you signed in. Check this Pi's clock, then try signing in again.`,
		declined: (provider: string) => `Signing in to ${provider} was declined. Try signing in again.`,
		cancelled: "Signing in was cancelled.",
		slowAnswer: (provider: string) => `${provider} took too long to answer. Try signing in again.`,
		noCodeSignIn: (provider: string) =>
			`${provider} doesn't let you sign in with a code here. Sign in with your browser instead.`,
		noApiKey: (provider: string) =>
			`${provider} gave Pi no API key. Finish setting up your account there, then try again.`,
		notAccepted: (provider: string) => `${provider} didn't let you sign in. Try signing in again.`,
		notCompleted: (provider: string) => `Signing in to ${provider} didn't finish. Try signing in again.`,
		refused: (provider: string) => `${provider} refused to sign you in.`,
		notUnderstood: (provider: string) => `${provider} answered in a way Pi doesn't understand. Try again later.`,
		unreachable: (provider: string) => `Pi couldn't reach ${provider}. Check this Pi's connection, then try again.`,
		expired: "Signing in took too long.",
		stopped: "Signing in was interrupted. Try signing in again.",
		noAttempt: "That attempt to sign in isn't yours, was used, or ran out. Try signing in again.",
	},
});
