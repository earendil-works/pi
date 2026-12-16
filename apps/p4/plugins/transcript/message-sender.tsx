// The sender line (`SenderLine`): who sent a message that is not the reader's, above its text (Max's Message spec).

import { Message } from "@earendil-works/elanor-react";
import { ShapesIcon, SmartToyIcon, useMessages } from "@earendil-works/p4/v1/web";
import type { SenderLineProps } from "./contract.web.ts";
import { useOpenConversation } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./transcript.module.css";

/**
 * The sender line (`Message.Sender`): a person's name; a robot as tall as the letters, then an agent's name; shapes,
 * then the name a plugin signs with.
 */
export function MessageSenderLine(props: SenderLineProps) {
	const { sender } = props;
	const { t } = useMessages(messages);
	switch (sender.kind) {
		case "person":
			return <Message.Sender data-transcript-sender={sender.kind}>{sender.name ?? t("someone")}</Message.Sender>;
		case "subagent":
			return <SubagentSender sender={sender} />;
		case "agent":
			return (
				<Message.Sender data-transcript-sender={sender.kind}>
					{/* Unnamed, the line reads "Agent": the robot needs no name of its own then. */}
					<SmartToyIcon aria-label={sender.title === undefined ? undefined : t("anAgent")} />
					{sender.title ?? t("anAgent")}
				</Message.Sender>
			);
		case "plugin":
			return (
				<Message.Sender data-transcript-sender={sender.kind}>
					{/* A plugin's code, not a person or an agent: its shape apart from both. */}
					<ShapesIcon aria-hidden />
					{sender.name}
				</Message.Sender>
			);
	}
}

/**
 * A subagent's sender line: a robot and its name (with a failure or a stop), opening it where the host can: beside the
 * conversation shown (a tab of the area), else in its view.
 */
function SubagentSender({ sender }: { readonly sender: Extract<SenderLineProps["sender"], { kind: "subagent" }> }) {
	const { t } = useMessages(messages);
	const open = useOpenConversation();
	const words =
		sender.outcome === "failed"
			? t("subagentFailed", sender.name)
			: sender.outcome === "stopped"
				? t("subagentStopped", sender.name)
				: sender.name;
	const name = (
		<>
			<SmartToyIcon aria-label={t("anAgent")} />
			{words}
		</>
	);
	return (
		<Message.Sender data-transcript-sender={sender.kind}>
			{open === undefined ? (
				name
			) : (
				<button
					// The name with its outcome ("reviewer · failed"): a label of the name alone would hide it.
					aria-label={t("openSubagent", words)}
					className={styles.senderOpen}
					data-transcript-sender-open={sender.conversation}
					onClick={() => open(sender.conversation, "beside")}
					type="button"
				>
					{name}
				</button>
			)}
		</Message.Sender>
	);
}
