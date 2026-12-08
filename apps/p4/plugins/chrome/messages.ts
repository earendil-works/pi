// The chrome's texts (everything that reaches the page is a message): the bar, the breadcrumb, the app switcher, the
// View menu and sheet, the Plugins chip, the connection, the account menu, the corner button, `/me` and its sign-ins,
// the page's notes and what a view that throws shows.

import { formatTime } from "@earendil-works/p4/v1";
import { chromePlugin } from "./plugin.ts";

/** How a sign-in's times show: one options object, so Chord keeps one formatter for it per reader's language. */
const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** The chrome's messages, by key. */
export const messages = chromePlugin.messages({
	en: {
		wordmark: "Pi",
		home: "Home",
		workspaces: "Workspaces",
		apps: "Apps",
		whereYouAre: "Where you are",
		more: "More",
		breadcrumb: "Where you are",
		view: "View",
		viewOf: (name: string) => `View of ${name}`,
		settings: "Settings",
		thisTab: "This tab",
		thisWorkspace: "This workspace",
		useAsHome: "Use as home for everyone",
		piSettings: "Pi settings",
		pluginsChanged: (count: number) => (count === 1 ? "1 plugin changed" : `${count} plugins changed`),
		applyFailed: "Apply failed",
		restartNeeded: "Restart needed",
		restartShort: "Restart",
		applyFailedShort: "Failed",
		changesShort: (count: number) => (count === 1 ? "1 change" : `${count} changes`),
		connected: "Connected",
		connecting: "Connecting…",
		offline: "Offline",
		account: "Account",
		signedInAs: (name: string) => `Signed in as ${name}`,
		me: "Your page",
		admin: "Admin",
		signOut: "Sign out",
		signOutFailed: "Signing out didn't work. Check the connection and try again.",
		signOutRefused: "This sign-in can't be ended here: another sign-in provider made it.",
		menu: "Menu",
		nothingToShow: "Nothing to show here yet.",
		notFound: "There is nothing at this address.",
		stopped: "This view stopped with an error.",
		details: "Details",
		meHint: "Only you see this page.",
		owner: "Owner",
		signIns: "Your sign-ins",
		signInsHint: "Every browser and device signed in as you. End one you no longer use.",
		thisBrowser: "This browser",
		aBrowser: "A browser",
		end: "End",
		since: (time: number) => `since ${formatTime(time, WHEN)}`,
		lastUsedAt: (time: number) => `last used ${formatTime(time, WHEN)}`,
	},
});
