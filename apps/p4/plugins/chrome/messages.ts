// The chrome's texts: everything that reaches the page is a message.

import { formatTime, type MessagesOf, type Translator } from "@earendil-works/p4/v1";
import { chromePlugin } from "./plugin.ts";

/**
 * A sign-in's last use, short enough for a fact on a phone's line: the day and the time, no year. One options object,
 * so Chord keeps one formatter for it per reader's language.
 */
const USED: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };

/** The day a sign-in was made. */
const DAY: Intl.DateTimeFormatOptions = { dateStyle: "medium" };

/** The chrome's messages, by key. */
export const messages = chromePlugin.messages({
	en: {
		// The plugin's title (its `pluginTitle`: the Plugins page, the add sheet's rows).
		plugin: "Page frame",
		home: "Home",
		apps: "Apps",
		// The app list (`app-tiles.tsx`): each row's way in, and the search above many apps.
		launch: "Launch",
		searchApps: "Search apps",
		more: "More",
		settings: "Settings",
		pluginsChanged: (count: number) => (count === 1 ? "1 plugin changed" : `${count} plugins changed`),
		applyFailed: "Apply failed",
		restartNeeded: "Restart needed",
		restartShort: "Restart",
		policyProblem: "Device policy has a problem",
		policyShort: "Policy",
		updatesAvailable: (count: number) => (count === 1 ? "1 plugin update" : `${count} plugin updates`),
		updatesShort: (count: number) => (count === 1 ? "1 update" : `${count} updates`),
		// The Plugins page (`plugins-page.tsx`).
		plugins: "Plugins",
		pluginsFailed: (count: number) => (count === 1 ? "1 plugin failed" : `${count} plugins failed`),
		restartWhy: (why: string) => `Restart needed: ${why} changed`,
		changesToApply: (count: number) => (count === 1 ? "1 change to apply" : `${count} changes to apply`),
		allRunning: "All plugins running",
		applyChanges: (count: number) => (count === 1 ? "Apply 1 change" : `Apply ${count} changes`),
		applying: "Applying…",
		restartFiles: "Base files changed since the server started; a restart applies them:",
		restart: "Restart",
		restarting: "Restarting…",
		restartAsk: "Restart the server?",
		restartWhat:
			"It stops and starts again at once with the changed files. Running sessions pause and go on; open pages reload.",
		restartFileCount: (count: number) => (count === 1 ? "1 file" : `${count} files`),
		// The device policy over plugins on the Plugins page.
		restartPolicyWhy: "Restart needed: device policy changed",
		restartPolicy: "device policy",
		policyChanged: (fields: string, origins: string) => `Device policy changed: ${fields} (${origins})`,
		policyInvalid: "Device policy has a problem. The next start will refuse until it's fixed:",
		policyCheck: "p4 config check says more.",
		ownFolderOff: (origin: string) =>
			`Your plugin folders (p4 paths: plugins) aren't loaded: set by device policy (${origin})`,
		problems: "Plugins not loaded",
		lastApply: (seq: number) => `Last apply #${seq}`,
		stoppedAt: (step: string) => `Stopped at ${step}`,
		notCompared: "Not every base was compared",
		stateFailed: "failed",
		stateFailedChanged: "failed · changed since",
		stateChanged: "changed",
		stateInstall: "to install",
		stateRunning: "running",
		stateRefused: "refused",
		stateRefusedRunning: "refused · still running",
		stateShadowed: "shadowed",
		stateOff: "off",
		stateOffPending: "off · not removed everywhere yet",
		stateOnPending: "on · not running everywhere yet",
		refusedWhy: "Why it is refused",
		shadowedBy: (folder: string) => `Shadowed by ${folder}: this Pi loads its own copy`,
		morePlugins: "More plugins",
		pluginState: "State",
		pluginFolder: "Folder",
		pluginRuns: "Runs on",
		failsOn: (host: string) => `Fails on ${host}`,
		hostServer: "the server",
		hostPage: "the page",
		hostSession: "a session",
		hostReloaded: "reloaded",
		hostStopped: "stopped",
		hostFailed: "failed",
		applyFailedShort: "Failed",
		changesShort: (count: number) => (count === 1 ? "1 change" : `${count} changes`),
		connecting: "Connecting…",
		offline: "Offline",
		// The account's name (`account.tsx`): the person's name as it shows, then what it opens; the modal route's name
		// where the person's own is not drawn (the corner's menu and sheet, the modal route's navigation).
		account: (name: string) => `${name}, your settings`,
		me: "Your settings",
		signOut: "Sign out",
		signOutFailed: "Signing out didn't work. Check the connection and try again.",
		signOutRefused: "This browser can't be signed out here: another sign-in provider signed it in.",
		menu: "Menu",
		nothingToShow: "Nothing to show here yet.",
		openPlugins: "Open Plugins",
		notFound: "There is nothing at this address.",
		stopped: "This view stopped with an error.",
		details: "Details",
		// The person's own modal route (`me-modal-route.tsx`): its groups of sections, its sections, the profile's rows, its
		// ways out.
		you: "You",
		yourPreferences: "Your preferences",
		signInsAndSecurity: "Sign-ins and security",
		profile: "Profile",
		name: "Name",
		role: "Role",
		member: "Person",
		groups: "Groups",
		noGroups: "None",
		close: "Close",
		back: "Back",
		preferences: "Preferences",
		// The chrome's preferences' groups.
		appearance: "Appearance",
		languageAndRegion: "Language and region",
		theme: "Theme",
		system: "System",
		light: "Light",
		dark: "Dark",
		language: "Language",
		thisPi: "This Pi",
		startApp: "Start app",
		startAppLine: "The app everyone lands on by default",
		chooseStartApp: "Choose an app",
		textBigger: "Bigger text",
		textSmaller: "Smaller text",
		textReset: "Actual text size",
		// The chrome's commands (`commands.tsx`, `plugins-commands.tsx`) beside the text size's.
		openMe: "Open your settings",
		switchApp: "Switch app…",
		applyPluginChanges: "Apply plugin changes",
		restartServer: "Restart server",
		browserLanguage: "Browser language",
		unavailableLanguage: (locale: string) => `${locale} (not available)`,
		owner: "Owner",
		// The Sign-ins section (`me-sign-ins.tsx`): its groups, each sign-in's facts, its Sign out and that one's question.
		signIns: "Sign-ins",
		signInsHint: "Every browser and device signed in as you.",
		thisBrowser: "This browser",
		otherSignIns: "Other sign-ins",
		noOtherSignIns: "No other browser or device is signed in as you.",
		aBrowser: "A browser",
		lastUsed: (time: number) => `Last used ${formatTime(time, USED)}`,
		signedIn: (time: number) => `Signed in ${formatTime(time, DAY)}`,
		signedInWith: (time: number, via: string) => `Signed in ${formatTime(time, DAY)} with ${via}`,
		signOutOf: (name: string) => `Sign out ${name}`,
		signOutOfAsk: (name: string) => `Sign out ${name}?`,
		signOutOfWhat: (time: number) => `Last used ${formatTime(time, USED)}. It has to sign in again.`,
		signedOut: (name: string) => `Signed out ${name}`,
		signOutHere: "Sign out of this browser",
		signOutHereAsk: "Sign out of this browser?",
		signOutHereWhat: "This browser has to sign in again.",
	},
});

/** The chrome's messages in the reader's language (`useMessages(messages).t`). */
export type ChromeWords = Translator<(typeof messages)["namespace"], MessagesOf<typeof messages>>;
