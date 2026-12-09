// The chrome's texts (everything that reaches the page is a message): the bar, the app switcher, the View sheet, a
// title row's Settings, the Plugins chip, the connection, the account menu, the corner button, `/me` and its sign-ins,
// the page's notes and what a view that throws shows.

import { formatTime } from "@earendil-works/p4/v1";
import { chromePlugin } from "./plugin.ts";

/** How a sign-in's times show: one options object, so Chord keeps one formatter for it per reader's language. */
const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** A sign-in row's last use, short enough for a phone's row end: the day and the time, no year. */
const SHORT: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };

/** The chrome's messages, by key. */
export const messages = chromePlugin.messages({
	en: {
		// The plugin's title (its `pluginTitle`: the Plugins page, the add sheet's rows).
		plugin: "Page frame",
		home: "Home",
		apps: "Apps",
		more: "More",
		view: "View",
		settings: "Settings",
		settingsOf: (name: string) => `Settings of ${name}`,
		thisTab: "This tab",
		pluginsChanged: (count: number) => (count === 1 ? "1 plugin changed" : `${count} plugins changed`),
		applyFailed: "Apply failed",
		restartNeeded: "Restart needed",
		restartShort: "Restart",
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
		problems: "Plugins not loaded",
		lastApply: (seq: number) => `Last apply #${seq}`,
		stoppedAt: (step: string) => `Stopped at ${step}`,
		notCompared: "Not every base was compared",
		stateFailed: "failed",
		stateFailedChanged: "failed · changed since",
		stateChanged: "changed",
		stateInstall: "to install",
		stateRunning: "running",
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
		connected: "Connected",
		connecting: "Connecting…",
		offline: "Offline",
		account: "Account",
		signedInAs: (name: string) => `Signed in as ${name}`,
		me: "Your page",
		signOut: "Sign out",
		signOutFailed: "Signing out didn't work. Check the connection and try again.",
		signOutRefused: "This sign-in can't be ended here: another sign-in provider made it.",
		menu: "Menu",
		nothingToShow: "Nothing to show here yet.",
		notFound: "There is nothing at this address.",
		stopped: "This view stopped with an error.",
		details: "Details",
		meHint: "Only you see this page.",
		preferences: "Preferences",
		theme: "Theme",
		system: "System",
		light: "Light",
		dark: "Dark",
		language: "Language",
		browserLanguage: "Browser language",
		unavailableLanguage: (locale: string) => `${locale} (not available)`,
		owner: "Owner",
		signIns: "Your sign-ins",
		signInsHint: "Every browser and device signed in as you. End one you no longer use.",
		thisBrowser: "This browser",
		aBrowser: "A browser",
		end: "End",
		// A sign-in's sheet: its rows' labels and their times.
		via: "Signed in with",
		sinceLabel: "Since",
		lastUsedLabel: "Last used",
		when: (time: number) => formatTime(time, WHEN),
		whenShort: (time: number) => formatTime(time, SHORT),
	},
});
