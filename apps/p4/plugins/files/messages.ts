// The files plugin's texts people see: the side pane's (its uploads too), what a refused path or a failing machine
// says, and what a file mention is. Imported by the server's refusals and by every facet that renders.

import { filesPlugin } from "./plugin.ts";

/** The files plugin's texts, by key. */
export const messages = filesPlugin.messages({
	en: {
		title: "Files",
		loading: "Loading…",
		empty: "This folder is empty.",
		more: "More",
		download: "Download",
		upload: "Upload",
		/** The folder's region, where files dropped are uploaded. */
		folder: "Folder",
		/** The question before an upload replaces a file of its name. */
		replace: (name: string) => `Replace ${name}?`,
		replaceYes: "Replace",
		cancel: "Cancel",
		dismiss: "Dismiss",
		/** An upload under way: its name and how much of it went. */
		uploading: (name: string, percent: number) => `${name}: ${percent}%`,
		uploadRefused: "You may not upload here.",
		uploadFailed: "The upload failed.",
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
		// The pickers' (ERNDL-1438).
		pickFolder: "Pick a folder",
		pickFile: "Pick a file",
		useFolder: "Use this folder",
		home: "Home",
		noFolders: "No folders here.",
		browse: "Browse",
		/** What a file mention is, to a screen reader and in its chip's tooltip. */
		fileMention: "file",
		/** The first item of a path completion's step: the folder being listed, mentioned itself. */
		mentionFolder: "Mention this folder",
	},
});
