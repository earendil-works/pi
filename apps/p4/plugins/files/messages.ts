// The files plugin's texts people see: the side pane's, and what a refused path or a failing machine says. Imported by
// the server's refusals and by every facet that renders.

import { filesPlugin } from "./plugin.ts";

/** The files plugin's texts, by key. */
export const messages = filesPlugin.messages({
	en: {
		title: "Files",
		loading: "Loading…",
		empty: "This folder is empty.",
		more: "More",
		download: "Download",
		tooLarge: "This file can't be shown here.",
		up: "Up",
		open: "Open in Files",
		path: "Path",
		hidden: "This folder is Pi's own.",
		notFound: "This file or folder is not here.",
		notFolder: "This is not a folder.",
		notFile: "This is not a file.",
		noSignIn: "Sign in again to download.",
		noMachine: "No machine is available to you here.",
		unreachable: "This machine can't be reached now.",
		/** A machine's failure, in its own words. */
		failed: (detail: string) => `The machine said: ${detail}`,
	},
});
