// The documents plugin's texts people see: its ticks' labels, the view's texts and the refusals a person can cause.

import { markdownDocumentsPlugin } from "./plugin.ts";

/** The documents plugin's texts, by key. */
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
	},
});
