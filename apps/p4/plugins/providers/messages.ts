// The providers plugin's texts people see (decision 65): the interface's ticks' labels, the add dialog's heading, the
// sign-in form's, the Settings part's and the model picker's texts, the model mentions' groups and descriptions, and
// the refusals a person can cause. Imported by the contract, the server's objects and every facet that renders.

import { providersPlugin } from "./plugin.ts";

/** The providers plugin's texts, by key. */
export const messages = providersPlugin.messages({
	en: {
		// The plugin's title (its `pluginTitle`: the Plugins page, the add sheet's rows).
		plugin: "Model providers",
		modelProviders: "Model providers",
		modelProvider: "Model provider",
		tickRead: "See",
		tickUse: "Use",
		tickManage: "Manage",
		/** A text the provider gives as it is (a sign-in method's name: "Anthropic API key"). */
		providerText: (text: string) => text,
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
		// The Settings part.
		provider: "Provider",
		status: "Status",
		signedIn: "Signed in",
		signedInHow: (how: string) => `Signed in · ${how}`,
		methodSubscription: "subscription",
		methodApiKey: "API key",
		/** A login from an environment variable: the variable it follows. */
		fromVariable: (variable: string) => `From environment variable ${variable}`,
		/** `fromVariable` while the server can't follow the variable (its watch failed): a restart follows it again. */
		fromVariableNotFollowed: (variable: string) =>
			`From environment variable ${variable} · changes aren't picked up until Pi restarts`,
		signInAgain: "Sign in again",
		finishSignIn: "Finish signing in first.",
		models: "Models",
		noModels: "No models for this account.",
		// The model picker.
		model: "Model",
		/** A model's name as its skeleton's size while the models load; never shown. */
		modelSkeleton: "Model name",
		chooseModel: "Choose a model",
		noModel: "No model chosen",
		noModelRow: "No model",
		search: "Search models",
		noneFound: "No models found.",
		notAvailable: "Not available here",
		noProviders: "No models here: a model provider in this workspace or above gives them",
		noModelsHere: "No models here: a model provider in this place or above gives them.",
		addProvider: "Add a model provider",
		/** `noProviders` above a composer's field, and why sending doesn't help. */
		noModelsNotice: (noProviders: string) => `${noProviders}. Messages get no answer until one does.`,
		modelGone: (model: string) =>
			`${model} isn't offered here any more: messages get no answer until another model is chosen.`,
		thinkingLevel: "Thinking level",
		thinking: "Thinking",
		pickedModel: (name: string, provider: string) => `Model: ${name} (${provider})`,
		pickedLevel: (level: string) => `Thinking level: ${level}`,
		// The model choice's mention types: their groups in the `@` suggestions, and what a chip is to a screen reader.
		modelsTitle: "Models",
		modelMention: "model",
		thinkingTitle: "Thinking levels",
		thinkingMention: "thinking level",
		// Refusals a person can cause.
		noAttempt: "That sign-in is not yours, was used, or ran out. Sign in again.",
		otherFlow: "That sign-in was for another provider.",
		notInSession: "Nothing of this session is given to you.",
		notPresent: "You are not in this workspace.",
		notOffered: "This model is not offered here.",
		signInFirst: "Sign in to this provider again.",
		providersLine: "The sign-ins the sessions here use for models.",
	},
});
