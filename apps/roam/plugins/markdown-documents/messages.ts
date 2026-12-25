// The Markdown documents plugin's texts people see: its ticks' labels, the view's texts, the document tools' Settings
// and the refusals a person can cause.

import { markdownDocumentsPlugin } from "./plugin.ts";

/** The Markdown documents plugin's texts, by key. */
export const messages = markdownDocumentsPlugin.messages({
	en: {
		kindTitle: "Document",
		tickRead: "Read",
		tickWrite: "Write",
		view: "Document",
		edit: "Edit",
		done: "Done",
		source: "Markdown",
		empty: "This document is empty.",
		unsaved: "These comments can't be kept on this device.",
		comment: "Comment",
		commentLabel: "Your comment",
		add: "Add",
		cancel: "Cancel",
		comments: (count: number) => (count === 1 ? "1 comment to send" : `${count} comments to send`),
		deleted: "Its text was deleted.",
		send: "Send",
		clear: "Clear all",
		remove: "Remove",
		tooLarge: "The document would be larger than 2 MiB.",
		noSession: "Comments go to the agent of the session a document is in: this one is in none.",
		mayNotSend: "You may not send messages to this session's agent.",
		tooLong: "These comments are too long to send at once: send fewer.",
		cannotAdd: "This comment can't be added now: the comments to send changed. Send or clear them first.",
		// The document tools' Settings (`switchesPage`): the note, what hiding them means, a row per switch.
		toolsTitle: "Document tools",
		toolsNote: "Agents write documents with you: plans, reports, notes.",
		toolsHidden: "Disabled here: agents here and below get no document tools.",
		toolRead: "Read documents",
		toolWrite: "Rewrite documents",
		toolWriteLine: "Replaces the whole text at once.",
		toolEdit: "Edit documents",
		toolEditLine: "Changes parts of the text.",
		toolMake: "Make documents",
	},
});
