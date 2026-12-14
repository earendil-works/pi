// The sender line (`SenderLine` of contract.web.ts): who sent a message that is not the reader's, above its text, as
// every transcript shows it (Max's Message spec, "Who it is from"; Ramiz's p3 c6fedb0e8, `message-sender.tsx`). A
// subagent's opens its view on a press where the host opens conversations (`useOpenConversation`: the session's own
// view, the coding app's frame), an archived one's too.

import { Message } from "@earendil-works/elanor-react";
import { SmartToyIcon, useMessages } from "@earendil-works/p4/v1/web";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import type { SenderLineProps } from "./contract.web.ts";
import { useOpenConversation } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./transcript.module.css";

/** The sender line (`Message.Sender`): a person's name; a robot as tall as the letters, then an agent's name. */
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
	}
}

/** A subagent's sender line: a robot and its name (with a failure or a stop), opening its view where the host can. */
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
					{...PANE_OPENS}
					// The name with its outcome ("reviewer · failed"): a label of the name alone would hide it.
					aria-label={t("openSubagent", words)}
					className={styles.senderOpen}
					data-transcript-sender-open={sender.conversation}
					onClick={() => open(sender.conversation)}
					type="button"
				>
					{name}
				</button>
			)}
		</Message.Sender>
	);
}
