// The Markdown documents plugin's texts people see: its ticks' labels, the view's texts and the refusals a person can
// cause.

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
		unsaved: "This browser couldn't save these comments, so they're lost when you close the page.",
		comment: "Comment",
		commentLabel: "Your comment",
		add: "Add",
		cancel: "Cancel",
		comments: (count: number) => (count === 1 ? "1 comment to send" : `${count} comments to send`),
		deleted: "This text was deleted from the document.",
		send: "Send",
		clear: "Clear all",
		remove: "Remove",
		tooLarge: "The document would be larger than 2 MiB. Shorten it and try again.",
		noSession: "This document isn't in a session, so there's no agent to send comments to.",
		mayNotSend: "You may not send messages to this session's agent.",
		tooLong: "These comments are too long to send at once. Send fewer at a time.",
		cannotAdd:
			"The comments to send changed in the meantime, so this comment can't be added. Send or clear them first.",
	},
});
