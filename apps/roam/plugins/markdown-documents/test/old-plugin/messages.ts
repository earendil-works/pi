// The Markdown documents plugin's version before the live text, kept as it shipped: old-store.test.ts makes its old
// documents with it. This file below is that version's, unchanged.
//
// The Markdown documents plugin's texts people see: its ticks' labels, the view's texts and the refusals a person can
// cause.

import { markdownDocumentsPlugin } from "./plugin.ts";

/** The Markdown documents plugin's texts, by key. */
export const messages = markdownDocumentsPlugin.messages({
	en: {
		plugin: "Documents",
		kindTitle: "Document",
		tickRead: "Read",
		tickWrite: "Write",
		view: "Document",
		version: (version: number) => `Version ${version}`,
		newest: "Newest",
		edit: "Edit",
		save: "Save",
		cancel: "Cancel",
		source: "Markdown",
		empty: "This document is empty.",
		unsaved: "This draft can't be saved on this device.",
		comment: "Comment",
		commentLabel: "Your comment",
		add: "Add",
		comments: (count: number) => (count === 1 ? "1 comment to send" : `${count} comments to send`),
		otherVersion: (count: number, version: number) =>
			`${count === 1 ? "1 comment" : `${count} comments`} on version ${version}: send or clear them to comment on another.`,
		send: "Send",
		clear: "Clear",
		remove: "Remove",
		noVersion: "This version of the document is not here.",
		notNewest: "The document changed meanwhile: a newer version is there.",
		editNotFound: "A replacement's text is not in the document.",
		editNotUnique: "A replacement's text is in the document more than once.",
		tooLarge: "The document would be larger than 2 MiB.",
		outsideText: "A comment's place is outside the document's text.",
		splitsCharacter: "A comment's place splits a character.",
		noSession: "Comments go to the agent of the session a document is in: this one is in none.",
		mayNotSend: "You may not send messages to this session's agent.",
		tooLong: "These comments are too long to send at once: send fewer.",
		saveFailed: "The document could not be saved.",
		noSignIn: "Saving a document needs a sign-in.",
		cannotAdd: "This comment can't be added now: the comments to send changed. Send or clear them first.",
	},
});
