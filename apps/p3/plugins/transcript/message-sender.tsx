// Who sent a message that is not the reader's, above its text, as every transcript shows it (Max's Message spec, "Who
// it is from"): offered to other plugins as the `SenderLine` component of `contract.web.tsx`.

import { Message } from "@earendil-works/elanor-react";
import { SmartToyIcon, useMessages } from "@earendil-works/p3/v1/web";
import { messages } from "./messages.ts";

/**
 * Who sent a message that is not the reader's: a person (`name` `undefined` while the page does not know it), a
 * subagent with what its message is, or another agent (another session by its title once the page knows it; the
 * session's own conversations, the server, an input that names no one).
 */
export type MessageSender =
	| { readonly kind: "person"; readonly name: string | undefined }
	| {
			readonly kind: "subagent";
			readonly name: string;
			/** Its report, the report of its failure, or (only in sessions p2 wrote) a question or a note. */
			readonly intent: "answered" | "failed" | "question" | "note";
	  }
	| { readonly kind: "agent"; readonly title: string | undefined };

/** What `SenderLine` is placed with, in a `Message.Bubble` before its pictures and text. */
export type SenderLineProps = { readonly sender: MessageSender };

/** The sender line (`Message.Sender`): a person's name; a robot as tall as the letters, then an agent's name. */
export function MessageSenderLine(props: SenderLineProps) {
	const { sender } = props;
	const { t } = useMessages(messages);
	switch (sender.kind) {
		case "person":
			return <Message.Sender>{sender.name ?? t("someone")}</Message.Sender>;
		case "subagent":
			return (
				<Message.Sender>
					<SmartToyIcon aria-label={t("anAgent")} />
					{subagentName(sender, (name) => t("subagentFailed", name))}
				</Message.Sender>
			);
		case "agent":
			return (
				<Message.Sender>
					{/* Unnamed, the line reads "Agent": the robot needs no name of its own then. */}
					<SmartToyIcon aria-label={sender.title === undefined ? undefined : t("anAgent")} />
					{sender.title ?? t("anAgent")}
				</Message.Sender>
			);
	}
}

/** A subagent's name, and what its message is when that is not its report: it failed, it asks, it notes. */
function subagentName(sender: Extract<MessageSender, { kind: "subagent" }>, failed: (name: string) => string): string {
	switch (sender.intent) {
		case "answered":
			return sender.name;
		case "failed":
			return failed(sender.name);
		// p3 records no such intent (only p2's `p2.agent-message` entries do), so they have no words in the catalog.
		case "question":
		case "note":
			return `${sender.name} · ${sender.intent}`;
	}
}
