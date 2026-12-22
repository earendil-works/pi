// The home plugin's texts people see: the app's title; the first run's hero, apps, floor, caption, provider choice,
// Session defaults and Radius rows; the returning Home's welcome and Models; the guest Home's lines.

import { homePlugin } from "./plugin.ts";

/** The English list of the things Global holds ("A, B, and C"): one formatter, made once. */
const LIST = new Intl.ListFormat("en", { type: "conjunction" });

/** The home plugin's texts, by key. */
export const messages = homePlugin.messages({
	en: {
		app: "Home",
		taglineCraft: "Craft anything,",
		taglineWith: "with anyone,",
		taglineWhere: "anywhere",
		// The three phrases above, in their order, joined as this language writes them (or reordered): the code draws each
		// phrase in a box of its own.
		tagline: (phrases: readonly string[]) => phrases.join(" "),
		heroLabel: (line: string) => `Pi Roam: ${line}`,
		coding: "Coding",
		ready: "Ready",
		mapLabel: "Your Pi: its apps, and the things in Global",
		slotLabel: "The model provider you're adding",
		addingProvider: "You're adding a thing: a model provider.",
		// The things Global already holds, by name, in this language's list: the code puts a button at each name.
		othersLine: (names: readonly string[]) => `Global already holds others, like ${LIST.format(names)}.`,
		showInGlobal: (name: string) => `${name}: show it in Global`,
		// What was added, by name: the code puts the name, in bold, where this language does.
		addedLine: (name: string) => `Added to Global: ${name}. Every project and session below inherits it.`,
		notSignedIn: "Not signed in",
		notSetUp: "Not set up",
		onlyThisDevice: "Only on this device",
		comingSoon: "Coming soon",
		pickProvider: "Pick a model provider",
		signInRadius: "Sign in to Radius",
		signInOpenRouter: "Sign in with OpenRouter",
		radiusWhy: "Use models through Radius, open this Pi from anywhere and work in it with others.",
		radiusPoints: "Inference, Roaming, Multiplayer.",
		pointInference: "Inference",
		pointRoaming: "Roaming",
		pointMultiplayer: "Multiplayer",
		moreProviders: "More model providers",
		allProviders: "All model providers",
		orCompatible: "Or a compatible endpoint",
		showAllProviders: "Show all model providers",
		showFewerProviders: "Show fewer model providers",
		waitingSignIn: "Waiting for you to sign in…",
		cancel: "Cancel",
		signedInModels: (count: number) => `Signed in · ${count} models`,
		signedIn: "Signed in",
		enableRadiusModels: "Enable Radius models",
		radiusModelsOff: "Radius models are off: turn them on under Global → Radius connection.",
		connected: "Connected",
		sessionDefaults: "Session defaults",
		global: "Global",
		continue: "Continue",
		radius: "Radius",
		openAnywhere: "Open this Pi from anywhere",
		openAnywhereHint: "Through Radius, from any browser. You can turn it off any time.",
		backupsOfPi: "Backups of this Pi",
		on: "On",
		machines: "Machines",
		fromRadius: (count: number) => `This device · ${count} from Radius`,
		radiusAccount: (user: string, organization: string) => `${user} (${organization})`,
		welcome: (name: string) => `Welcome, ${name}`,
		squareInherited: (name: string) => `${name}, inherited`,
		squareDisabledHere: (name: string) => `${name}, disabled here`,
		models: "Models",
		loadingModels: "Loading models…",
		modelsUnavailable: "Models unavailable",
		noModels: "No models available",
		modelsCount: (count: number) => (count === 1 ? "1 model" : `${count} models`),
		addProvider: "Add provider",
		addMoreProviders: "Add more providers",
		backToModels: "Back to Models",
		guestLead: "Open what's shared with you in an app",
		guestNothing: "Nothing on this Pi is shared with you yet.",
	},
});
