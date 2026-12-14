// The `subagent` tool's card (target §18 "Tool cards").
// A subagent's name in a call opens the conversation the call resolved (its result's details keep it), whoever has the
// name later.

import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { useMessages } from "@earendil-works/p4/v1/web";
import { type ToolCall, type ToolCard, useOpenConversation } from "@earendil-works/p4/v1/web/transcript";
import { wordsOf } from "./card-words.ts";
import { messages } from "./messages.ts";
import styles from "./subagents.module.css";

/** The subagent tool's card (see the file's head). */
export const subagentCard: ToolCard = {
	describe: (call) => {
		const { verb, name } = wordsOf(call);
		return { kind: "agent", verb, object: name };
	},
	running: (call) => {
		const { verb, name, spawn } = wordsOf(call);
		return { kind: "agent", verb: spawn ? messages.message("spawning") : verb, object: name };
	},
	summary: (count) => ({ message: messages.message("calls", count), count }),
	hasResult: (call) => (wordsOf(call).name === undefined ? false : "inline"),
	result: SubagentName,
};

/** The subagent a call names, opening its transcript where the host can. */
function SubagentName({ call }: { readonly call: ToolCall }) {
	const { t } = useMessages(messages);
	const open = useOpenConversation();
	const { name } = wordsOf(call);
	if (name === undefined) return null;
	const conversation = resolved(call);
	if (open === undefined || conversation === undefined) return <span className={styles.cardName}>{name}</span>;
	return (
		<button
			aria-label={t("openAgent", name)}
			className={styles.cardName}
			data-subagent-card-open={name}
			onClick={() => open(conversation)}
			type="button"
		>
			{name}
		</button>
	);
}

/** The conversation the call resolved, from its result's details (none while it runs). */
function resolved(call: ToolCall): ConversationKey | undefined {
	// Stored with the result: read as unknown.
	const conversation = (call.details as { readonly conversation?: unknown } | null | undefined)?.conversation;
	return typeof conversation === "string" ? (conversation as ConversationKey) : undefined;
}
