// The providers plugin's texts people see, the refusals a person can cause among them.

import { formatNumber, formatTime } from "@earendil-works/pi-roam/v1";
import { providersPlugin } from "./plugin.ts";

/** How `refreshedAt` shows the time: one options object, so Chord keeps one formatter for it per reader's language. */
const REFRESHED: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** How a lifetime shows each unit: one options object per unit, so Chord keeps one formatter for each. */
const HOURS: Intl.NumberFormatOptions = { style: "unit", unit: "hour", unitDisplay: "long" };
const MINUTES: Intl.NumberFormatOptions = { style: "unit", unit: "minute", unitDisplay: "long" };
const SECONDS: Intl.NumberFormatOptions = { style: "unit", unit: "second", unitDisplay: "long" };

/** `seconds` in the largest unit that divides it: "1 hour", "5 minutes", "90 seconds". */
function lifetime(seconds: number): string {
	if (seconds % 3600 === 0) return formatNumber(seconds / 3600, HOURS);
	if (seconds % 60 === 0) return formatNumber(seconds / 60, MINUTES);
	return formatNumber(seconds, SECONDS);
}

/** The English list of variables ("$A, $B, and $C"): one formatter, made once. */
const LIST = new Intl.ListFormat("en", { type: "conjunction" });

/** The providers plugin's texts, by key. */
export const messages = providersPlugin.messages({
	en: {
		modelProvider: "Model provider",
		tickRead: "See",
		tickUse: "Use",
		tickManage: "Manage",
		tickConfigure: "Configure",
		tickSignIn: "Sign in",
		/** A text the provider gives as it is (a sign-in method's name: "Anthropic API key"). */
		providerText: (text: string) => text,
		// The Settings part.
		provider: "Provider",
		status: "Status",
		signedIn: "Signed in",
		signedInHow: (how: string) => `Signed in · ${how}`,
		methodSubscription: "subscription",
		methodApiKey: "API key",
		signInAgain: "Sign in again",
		finishSignIn: "Finish signing in first.",
		models: "Models",
		hideModels: "Hide models",
		noModels: "No models for this account.",
		/** A model provider whose models can't be listed now (its provider's module won't load, say). */
		modelsUnlisted: "This provider's models can't be listed right now.",
		/** When the models were last refreshed from their live catalog: the label, the time, or not yet. */
		modelsRefreshedLabel: "Models last refreshed",
		refreshedAt: (at: number) => formatTime(at, REFRESHED),
		notRefreshedYet: "Not yet",
		refreshModels: "Refresh models",
		refreshFailed: "Couldn't refresh the models. Try again later.",
		noCatalog: "This provider's model list can't be refreshed.",
		// The prompt cache settings.
		promptCache: "Prompt cache",
		cacheRetention: "Cache retention",
		/** pi-ai's prompt cache retention tiers; how long each lasts is the model's. */
		retentionShort: "Short",
		retentionLong: "Long",
		/** A tier with the lifetimes its models give it: "Short (5 minutes)". */
		retentionLifetimes: (tier: string, lifetimes: string) => `${tier} (${lifetimes})`,
		/** A prompt cache entry's lifetime, in the largest whole unit. */
		lifetime: (seconds: number) => lifetime(seconds),
		keepWarm: "Keep cache warm",
		keepWarmHint: "Refreshes a conversation's cache before it expires, when that costs less than writing it again.",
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
		noProviders: "No models available. They come from a model provider in this place or one above",
		noModelsHere: "No models available. They come from a model provider in this place or one above.",
		addProvider: "Add a model provider",
		/** `noProviders` above a composer's field, and why sending doesn't help. */
		noModelsNotice: (noProviders: string) => `${noProviders}. Until one is added, messages get no answer.`,
		modelGone: (model: string) =>
			`${model} is no longer available. Messages get no answer until you choose another model.`,
		thinkingLevel: "Thinking level",
		// The command menu's model commands (`model-commands.tsx`).
		changeModel: "Change model…",
		thinkingLevelCommand: "Thinking level…",
		/** What else Cmd+K finds Thinking level… by. */
		modelThinkingLevel: "Change model thinking",
		/** Thinking levels' page without a model to change the level of. */
		noModelChosen: "No model chosen yet.",
		/** Thinking levels' page over a model that doesn't reason. */
		noThinkingLevels: "This model has no thinking levels.",
		thinking: "Thinking",
		pickedModel: (name: string, provider: string) => `Model: ${name} (${provider})`,
		pickedLevel: (level: string) => `Thinking level: ${level}`,
		// The model choice's mention types: their groups in the `@` suggestions, and what a chip is to a screen reader.
		modelsTitle: "Models",
		modelMention: "model",
		thinkingTitle: "Thinking levels",
		thinkingMention: "thinking level",
		// Refusals a person can cause.
		noAttempt: "That attempt to sign in isn't yours, was used, or ran out. Try signing in again.",
		notInSession: "You don't have access to this session.",
		modelsUnavailable: "You don't have access to these models.",
		notPresent: "You aren't in this workspace.",
		notOffered: "This model isn't offered here.",
		signInFirst: "Sign in to this provider again.",
		// A provider's configuration refused (`check-config.ts`, `compose.ts`): fields and rules, never a value.
		checkName: "Use a provider name of 1 to 200 characters, without control characters.",
		checkSchema: (problem: string) => `This provider configuration isn't valid: ${problem}`,
		checkOauthIgnored: '"oauth" is ignored. Sign in with OAuth in the app instead.',
		checkAppKeys: "Set the key with Sign in and the headers under Headers, not in the configuration.",
		checkAdminLiteral: 'Anyone on this machine can read this file. Use "$NAME" or "!command" for the key instead.',
		checkModelTwice: (at: number) => `Model ${at} is listed twice.`,
		checkModelKey: "Set the key on the provider, not on a model or an override.",
		checkModelHeaders:
			"A model's headers take plain values only. Put a variable or a command on the provider instead.",
		checkRadiusRoute: "Radius's address and API come with its sign-in and can't be changed.",
		checkEmpty: 'Must specify "baseUrl", "headers", "compat", "modelOverrides", "models", "apiKey" or "authHeader".',
		checkModelApi: (at: number) => `Model ${at} uses an API this provider doesn't support.`,
		checkNoModels: 'List at least one model under "models".',
		checkCompatibleApi:
			'Set "api" on the provider or on each model to one of openai-completions, openai-responses, anthropic-messages, google-generative-ai, mistral-conversations.',
		checkNoAddress: 'Set "baseUrl" on the provider or on each model.',
		checkAddress: "Enter an address that starts with http:// or https://.",
		compatibleName: "Compatible endpoint",
		compatibleKey: "API key",
		noModelsRefresh: "This endpoint has no model list to refresh. Add its models in its Settings.",
		composeNoApi: (model: string) => `Model ${model} has no "api". Set it on the model or the provider.`,
		composeNoAddress: (model: string) => `Model ${model} has no "baseUrl". Set it on the model or the provider.`,
		// A request's key or header that couldn't be resolved, and the refusals of configuration writes. The variables
		// missing (`$NAME` each) come as the last parameters, one each: a message as data carries no list.
		keyMissing: (...names: string[]) =>
			`The key uses ${LIST.format(names)}, which ${names.length === 1 ? "isn't" : "aren't"} set in the login shell.`,
		keyFailed: "The key's command failed.",
		keyStopped: "The login shell's variables can't be read now.",
		headerMissing: (header: string, ...names: string[]) =>
			`Header ${header} uses ${LIST.format(names)}, which ${names.length === 1 ? "isn't" : "aren't"} set in the login shell.`,
		headerFailed: (header: string) => `The command of header ${header} failed.`,
		keySlow: "Getting the key took too long. Try again.",
		configStale: "This model's configuration changed meanwhile. Try again.",
		keySwitched: "The key changed while the request was made. Try again.",
		addressChanged: "The provider's address changed. Sign in again.",
		keyNotEnough: "This provider needs more than a key. Sign in from the app.",
		authHeaderNoKey: "The Bearer header needs a key.",
		ownersOnly: "Only an owner can change this provider, because its key or a header uses a variable or a command.",
		headerReference: "Only an owner can use a variable or a command, under Key.",
		keyValueLiteral: 'Enter "$NAME" or "!command" here. To enter the key itself, use Sign in.',
		changedMeanwhile: "This provider changed in the meantime. Reload and try again.",
		signInAtAddress: "This provider has its own address. Sign in again from its Settings.",
		checkModelId: (model: string) => `The model's id must be ${model}.`,
		keptField: (file: string) => `Set in this Pi's ${file}. Edit the file to change it.`,
		keyInFile: (file: string) =>
			`This provider's key is set in ${file}, so you can't sign in here. Edit the file to change it.`,
		keeperWaiting: "This provider can't be loaded right now, so it was left unchanged.",
		keptPending: "This provider's entry in models.json isn't in force. Run `pi-roam config check` to see why.",
		configNoLongerFits: "This provider's configuration is no longer valid after an update. Fix it with Edit as JSON.",
		// A provider's configuration in its Settings (`config-sheets.tsx`), under its heading.
		connection: "Connection",
		advanced: "Advanced",
		retryRead: "Reload values",
		savedReadFailed: "Saved, but the updated values couldn't be loaded.",
		details: "Details",
		copied: "Copied",
		signInNeeded: "Sign-in required",
		loading: "Loading…",
		positiveInteger: "Enter a whole number above 0.",
		requiredName: "Enter a name.",
		removeModelHint: (name: string) => `Remove ${name} from this provider for everyone who uses it?`,
		removeHeaderHint: (name: string) =>
			`Requests to this provider will no longer include the configured ${name} header.`,
		address: "Address",
		providerDefault: "Provider default",
		addressHint: "Requests go to this address instead of the provider's own. Leave it empty to use the provider's.",
		addressHintCompatible: "The server's address and the API it speaks.",
		api: "API",
		headers: "Headers",
		noHeaders: "No headers.",
		headerName: "Name",
		headerValue: "Value",
		removeHeader: "Remove",
		headerSet: "Set",
		fromCommand: "From a command",
		fromVariables: (names: readonly string[]) => `From ${LIST.format(names)}`,
		bearerHeader: "Bearer header",
		bearerHeaderHint: "Sends the key as Authorization: Bearer.",
		editAsJson: "Edit as JSON",
		editAsJsonHint: "Configuration as JSON, without the key and headers",
		notJson: (problem: string) => `Not JSON: ${problem}`,
		jsonNotObject: "Enter a JSON object with the provider's fields.",
		save: "Save",
		key: "Key",
		keyStored: "Signed in",
		keyNone: "Not set. Sign in to add one.",
		keyFromFile: (how: string) => `${how} (models.json)`,
		keyValue: "Key value",
		keyValueHint:
			'Enter "$NAME" to use a variable of the login shell, or "!command" to run a command on the server. Either is read for each request. To enter the key itself, use Sign in.',
		headerValues: "Header values",
		resetReasoning: "Reset reasoning",
		apiInherited: "Same as the endpoint",
		fieldImages: "Takes images",
		pricesHint: "Prices per million tokens. Leave a field empty for no price.",
		priceInput: "Input",
		priceOutput: "Output",
		priceCacheRead: "Cache reads",
		priceCacheWrite: "Cache writes",
		checkNumbers: "Enter whole numbers above 0 for the context window and max output, and 0 or more for prices.",
		anyKeyHint: "A local server takes any key.",
		addModel: "Add model",
		addedHere: "Added by hand, not from the provider's catalog.",
		removeModel: "Remove model",
		reset: "Reset",
		defaultValue: (value: string) => `Default: ${value}`,
		fieldId: "Id",
		fieldName: "Name",
		fieldContextWindow: "Context window",
		fieldMaxTokens: "Max output",
		fieldReasoning: "Reasoning",
		fieldInput: "Input",
		needsModel: "This provider's configuration changed. Try again.",
		notConfigurable: "This model provider has no configuration here.",
	},
});
