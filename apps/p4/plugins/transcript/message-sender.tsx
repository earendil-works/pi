// The sender line (`SenderLine` of contract.web.ts): who sent a message that is not the reader's, above its text, as
// every transcript shows it (Max's Message spec, "Who it is from"; Ramiz's p3 c6fedb0e8, `message-sender.tsx`).

import { Message } from "@earendil-works/elanor-react";
import { SmartToyIcon, useMessages } from "@earendil-works/p4/v1/web";
import type { MessageSender, SenderLineProps } from "./contract.web.ts";
import { messages } from "./messages.ts";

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
		// p4 records no such intent (only p2's `p2.agent-message` entries do), so they have no words in the catalog.
		case "question":
		case "note":
			return `${sender.name} · ${sender.intent}`;
	}
}
