// The files plugin's texts people see, imported by the server's refusals and by every facet that renders.

import { formatBytes } from "@earendil-works/pi-roam/v1";
import { filesPlugin } from "./plugin.ts";

/** The files plugin's texts, by key. */
export const messages = filesPlugin.messages({
	en: {
		title: "Files",
		/** The File pane's name: one file shown by its viewers. */
		fileTitle: "File",
		/** Browse files, the command (`files-commands.tsx`). */
		browseFiles: "Browse files",
		/** The File pane without a file (an address naming none). */
		noFile: "No file is open.",
		/** The File pane at a folder (a folder's mention), and how it opens it in the Files pane. */
		isFolder: "This is a folder.",
		openFolder: "Open in Files",
		loading: "Loading…",
		empty: "This folder is empty.",
		more: "Load more",
		download: "Download",
		/** The folder's region, where files dropped are uploaded. */
		folder: "Folder",
		/** The question before an upload replaces a file of its name. */
		replaceShort: "A file with this name already exists.",
		replaceYes: "Replace",
		replaceFile: (name: string) => `Replace ${name}`,
		/** An upload under way: how much of it went, in bytes. */
		sentOf: (sent: number, size: number) => `${formatBytes(sent)} of ${formatBytes(size)}`,
		/** A size in bytes, in the language read (`formatBytes`: "21 bytes", "1.5 kB"). */
		size: (bytes: number) => formatBytes(bytes),
		uploadProgress: (name: string) => `Uploading ${name}`,
		cancelUpload: (name: string) => `Cancel the upload of ${name}`,
		dismissUpload: (name: string) => `Dismiss the upload of ${name}`,
		retryUpload: (name: string) => `Retry uploading ${name}`,
		uploadHere: "Upload here…",
		folderMenu: (name: string) => `More for ${name}`,
		parentFolders: "Parent folders",
		// The Files pane's menu item going back to where the conversation it shows works.
		workingFolder: "Working folder",
		downloadFile: (name: string) => `Download ${name}`,
		/** The File pane's "…" menu at its foot, and its items. */
		fileMenu: (name: string) => `More for ${name}`,
		showInFiles: "Show in Files",
		copyPath: "Copy path",
		failedRetry: (why: string) => `${why} · Retry`,
		uploadRefused: "You may not upload here.",
		uploadFailed: "The upload failed.",
		/** Why nothing attaches in the composer here, a sentence said alone (a send handed over comes back with it). */
		attachRefused: "You may not upload to this machine.",
		attachNowhere: "There is no machine to upload to.",
		/**
		 * Why a file attached in the composer didn't upload, each the whole sentence with the file's name: the composer
		 * says it in the failures' notice (after other files' sentences) and in the file's tooltip.
		 */
		attachDenied: (name: string) => `${name} didn't upload: you may not upload to this machine.`,
		attachLost: (name: string) => `${name} didn't upload: the connection was lost.`,
		attachAnswered: (name: string, status: number) => `${name} didn't upload: the machine answered ${status}.`,
		tooLarge: "This file is too large to show here.",
		/** A picture whose bytes didn't come. */
		imageFailed: "This picture can't be shown.",
		/** A picture's press, opening it full screen; the full screen's buttons. */
		pictureShow: (name: string) => `View ${name}`,
		pictureActions: "Actions",
		pictureOpen: "Open in tab",
		pictureClose: "Close",
		/** A file whose bytes didn't come. */
		loadFailed: "This file can't be loaded.",
		/** A sound or video its element can't play. */
		mediaFailed: "This file can't be played here.",
		/** A PDF in a browser without a viewer of its own for PDFs in a page (Chrome on Android). */
		noPdfViewer: "This browser can't show PDFs here. Download the file to read it.",
		/** The viewers' names, each a choice of the File pane's viewers menu when a file has several. */
		viewerText: "Source",
		viewerMarkdown: "Rendered",
		viewerPicture: "Picture",
		viewerSound: "Sound",
		viewerVideo: "Video",
		viewerPdf: "PDF",
		viewerPage: "Page",
		/** A file's type as its name says it (a MIME type), after its size. */
		sizeAndType: (size: string, type: string) => `${size} · ${type}`,
		/** The viewers' menu, and its trigger's name for a screen reader with the one shown. */
		viewers: "Show as",
		viewersOf: (shown: string) => `Show as: ${shown}`,
		notFound: "This file or folder isn't here.",
		notFolder: "This isn't a folder.",
		notFile: "This isn't a file.",
		notPage: "This isn't an HTML page.",
		noSignIn: "Sign in again to download.",
		noMachine: "No machine is available to you here.",
		/** A path a person with Read on the machine (not Use) names outside the place's folders. */
		outsideFolders: "Only people who may use this machine can open files outside this place's folders.",
		/** An upload by a person with Read on the machine (not Use): only a message's attachments land. */
		viewOnly: "Only people who may use this machine can upload here.",
		/** A folder made by a person with Read on the machine (not Use). */
		makeNeedsUse: "Only people who may use this machine can make folders here.",
		/** A path full by another system than the machine's (`C:\work` on a POSIX machine). */
		notFullPath: "This isn't a full path on this machine.",
		unreachable: "This machine can't be reached now.",
		/** A machine's failure, in its own words. */
		failed: (detail: string) => `The machine said: ${detail}`,
		// The pickers'.
		pickFolder: "Pick a folder",
		pickFile: "Pick a file",
		useFolder: (folder: string) => `Use ${folder}`,
		filter: "Filter",
		retry: "Retry",
		noFolders: "No folders here.",
		/** A listing's menu item: hidden entries (dotfiles but a project's own) shown, or left out, in every listing. */
		showHidden: "Show hidden files",
		hideHidden: "Hide hidden files",
		/** What a file mention is, to a screen reader. */
		fileMention: "file",
		/** A file mention's chip, read aloud after its place and name: its path as the label says it. */
		chipPath: (path: string) => `, ${path}`,
		/** A pressed link to a path naming no file (`file-links.tsx`): several files end in it, or none. */
		linkChoose: "Which file?",
		linkNotFound: (path: string, folder: string) => `No file named ${path} in ${folder} or below.`,
		linkNotThere: (path: string) => `${path} doesn't exist.`,
		linkPartial: "This folder is large, so the search may have missed some files.",
		/** A file mention's chip: the place of a file uploaded from the browser. */
		uploadPlace: "Upload",
		/** A file mention's chip, composing: the agent can't read the file. */
		unavailable: "Pi can't read this",
		/** A file mention's chip, sent: the agent couldn't read the file. */
		notRead: "Pi couldn't read this",
		/** The first item of a path completion's step: the folder being listed, mentioned itself. */
		mentionFolder: "Mention this folder",
	},
});
