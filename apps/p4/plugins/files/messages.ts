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
		/** The folder's region, where files dropped are uploaded. */
		folder: "Folder",
		/** The question before an upload replaces a file of its name. */
		replaceShort: "Already there",
		replaceYes: "Replace",
		/** An upload under way: how much of it went. */
		sentOf: (sent: string, size: string) => `${sent} of ${size}`,
		uploadProgress: (name: string) => `Uploading ${name}`,
		cancelUpload: (name: string) => `Cancel the upload of ${name}`,
		dismissUpload: (name: string) => `Dismiss the upload of ${name}`,
		retryUpload: (name: string) => `Try the upload of ${name} again`,
		uploadHere: "Upload here…",
		folderMenu: (name: string) => `More for ${name}`,
		downloadFile: (name: string) => `Download ${name}`,
		showMore: "Show more",
		showLess: "Show less",
		failedRetry: (why: string) => `${why} · Retry`,
		uploadRefused: "You may not upload here.",
		uploadFailed: "The upload failed.",
		tooLarge: "This file can't be shown here.",
		/** A picture whose bytes didn't come. */
		imageFailed: "This picture can't be shown.",
		/** A sound or video its element can't play. */
		mediaFailed: "This file can't be played here.",
		open: "Open in Files",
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
		useFolder: (folder: string) => `Use ${folder}`,
		filter: "Filter",
		retry: "Retry",
		noFolders: "No folders here.",
		browse: "Browse",
		/** What a file mention is, to a screen reader and in its chip's tooltip. */
		fileMention: "file",
		/** The first item of a path completion's step: the folder being listed, mentioned itself. */
		mentionFolder: "Mention this folder",
	},
});
