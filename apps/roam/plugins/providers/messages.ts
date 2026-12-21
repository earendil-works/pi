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
		modelsUnlisted: "Its models can't be listed right now.",
		/** When the models were last refreshed from their live catalog: the label, the time, or not yet. */
		modelsRefreshedLabel: "Models last refreshed",
		refreshedAt: (at: number) => formatTime(at, REFRESHED),
		notRefreshedYet: "Not yet",
		refreshModels: "Refresh models",
		refreshFailed: "Couldn't refresh the models. Try again later.",
		noCatalog: "This provider's models aren't refreshed here.",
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
		keepWarmHint: "Refreshes a conversation's cache before it expires, while that costs less than writing it again.",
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
		notInSession: "Nothing of this session is given to you.",
		modelsUnavailable: "The models here aren't given to you.",
		notPresent: "You aren't in this workspace.",
		notOffered: "This model isn't offered here.",
		signInFirst: "Sign in to this provider again.",
		// A provider's configuration refused (`check-config.ts`, `compose.ts`): fields and rules, never a value.
		checkName: "Not a provider name: 1 to 200 characters, no control characters.",
		checkSchema: (problem: string) => `Not pi's provider entry: ${problem}`,
		checkOauthIgnored: "OAuth sign-ins are made in the app: oauth isn't applied.",
		checkAppKeys: "Set the key with Sign in, and headers in their rows: not in the configuration.",
		checkAdminLiteral: 'A key in a file anyone on this machine can read: use "$NAME" or "!command" instead.',
		checkModelTwice: (at: number) => `Model ${at} is listed twice.`,
		checkModelKey: "A model or an override takes no key: set it on the provider.",
		checkModelHeaders: "A model's headers take plain values: a variable or a command goes on the provider.",
		checkRadiusRoute: "Radius's address comes with its sign-in: baseUrl and api can't be set.",
		checkEmpty: 'Must specify "baseUrl", "headers", "compat", "modelOverrides", "models", "apiKey" or "authHeader".',
		checkModelApi: (at: number) => `Model ${at}: pi can't send to that API here.`,
		checkNoModels: "Lists no models.",
		checkCompatibleApi:
			"Speaks one of openai-completions, openai-responses, anthropic-messages, google-generative-ai, mistral-conversations.",
		checkNoAddress: "Needs an address (baseUrl), on the provider or each model.",
		checkAddress: "An address starts with http:// or https://.",
		compatibleName: "Compatible endpoint",
		compatibleKey: "API key",
		noModelsRefresh: "This endpoint's models are its configuration's: add them in its settings.",
		composeNoApi: (model: string) => `Model ${model}: no "api", on the provider or the model.`,
		composeNoAddress: (model: string) => `Model ${model}: no "baseUrl", on the provider or the model.`,
		// A request's key or header that couldn't be resolved, and the refusals of configuration writes. The variables
		// missing (`$NAME` each) come as the last parameters, one each: a message as data carries no list.
		keyMissing: (...names: string[]) =>
			`Its key reads ${LIST.format(names)}, which ${names.length === 1 ? "isn't" : "aren't"} set in the login shell.`,
		keyFailed: "Its key command failed.",
		keyStopped: "The login shell's variables can't be read now.",
		headerMissing: (header: string, ...names: string[]) =>
			`Header ${header} reads ${LIST.format(names)}, which ${names.length === 1 ? "isn't" : "aren't"} set in the login shell.`,
		headerFailed: (header: string) => `The command of header ${header} failed.`,
		keySlow: "Its key took too long.",
		configStale: "This model's configuration changed meanwhile. Try again.",
		keySwitched: "Its key changed while the request was made. Try again.",
		addressChanged: "Sign in again: its address changed.",
		keyNotEnough: "This provider needs more than a key: sign in in the app.",
		authHeaderNoKey: "The Bearer header needs a key.",
		ownersOnly: "Only an owner changes this provider: its key or a header reads a variable or runs a command.",
		headerReference: "Only an owner sets a variable or a command, under Key.",
		keyValueLiteral: "A key value reads a variable or runs a command: type a key with Sign in.",
		changedMeanwhile: "Changed meanwhile: reload.",
		signInAtAddress: "Sign in for its address in its Settings.",
		checkModelId: (model: string) => `The model's id must be ${model}.`,
		keptField: (file: string) => `Set in this Pi's ${file}: edit the file to change it.`,
		keyInFile: (file: string) => `Its key is set in ${file}: no sign-in here.`,
		keeperWaiting: "Its provider can't be loaded now: kept as it was.",
		keptPending: "Its entry in models.json isn't in force now: see `pi-roam config check`.",
		configNoLongerFits: "Its configuration no longer fits: edit it as JSON.",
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
		addressHint: "Requests go here instead of the provider's own address. Empty: the provider's own.",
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
		editAsJsonHint: "pi's provider entry, without the key and the provider's headers",
		notJson: (problem: string) => `Not JSON: ${problem}`,
		jsonNotObject: "Not a provider entry: an object of its fields.",
		save: "Save",
		key: "Key",
		keyStored: "Signed in",
		keyNone: "None: sign in",
		keyFromFile: (how: string) => `${how} (models.json)`,
		keyValue: "Key value",
		keyValueHint:
			'"$NAME" reads a variable of the login shell, "!command" runs a command on the server, per request. A key typed as it is goes through Sign in.',
		headerValues: "Header values",
		resetReasoning: "Reset reasoning",
		apiInherited: "The endpoint's",
		fieldImages: "Takes images",
		pricesHint: "Prices per million tokens; empty: none.",
		priceInput: "Input",
		priceOutput: "Output",
		priceCacheRead: "Cache reads",
		priceCacheWrite: "Cache writes",
		checkNumbers: "A context window and a max output are whole numbers above 0, a price a number of 0 or more.",
		anyKeyHint: "A local server takes any key.",
		addModel: "Add model",
		addedHere: "Added here: not in the provider's catalog.",
		removeModel: "Remove model",
		reset: "Reset",
		defaultValue: (value: string) => `Default: ${value}`,
		fieldId: "Id",
		fieldName: "Name",
		fieldContextWindow: "Context window",
		fieldMaxTokens: "Max output",
		fieldReasoning: "Reasoning",
		fieldInput: "Input",
		needsModel: "This provider's auth is per model: update.",
		notConfigurable: "This model provider has no configuration here.",
	},
});
