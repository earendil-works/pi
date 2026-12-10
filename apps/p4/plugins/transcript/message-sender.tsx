// The sender line (`SenderLine` of contract.web.ts): who sent a message that is not the reader's, above its text, as
// every transcript shows it (Max's Message spec, "Who it is from"; Ramiz's p3 c6fedb0e8, `message-sender.tsx`, without
// p2's question and note intents, which p4 never records).

import { Message } from "@earendil-works/elanor-react";
import { SmartToyIcon, useMessages } from "@earendil-works/p4/v1/web";
import type { SenderLineProps } from "./contract.web.ts";
import { messages } from "./messages.ts";

/** The sender line (`Message.Sender`): a person's name; a robot as tall as the letters, then an agent's name. */
export function MessageSenderLine(props: SenderLineProps) {
	const { sender } = props;
	const { t } = useMessages(messages);
	switch (sender.kind) {
		case "person":
			return <Message.Sender data-transcript-sender={sender.kind}>{sender.name ?? t("someone")}</Message.Sender>;
		case "subagent":
			return (
				<Message.Sender data-transcript-sender={sender.kind}>
					<SmartToyIcon aria-label={t("anAgent")} />
					{sender.intent === "failed"
						? t("subagentFailed", sender.name)
						: sender.intent === "stopped"
							? t("subagentStopped", sender.name)
							: sender.name}
				</Message.Sender>
			);
		case "agent":
			return (
				<Message.Sender data-transcript-sender={sender.kind}>
					{/* Unnamed, the line reads "Agent": the robot needs no name of its own then. */}
					<SmartToyIcon aria-label={sender.title === undefined ? undefined : t("anAgent")} />
					{sender.title ?? t("anAgent")}
				</Message.Sender>
			);
	}
}
