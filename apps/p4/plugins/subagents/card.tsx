// The `subagent` tool's card (target §18 "Tool cards"; ERNDL-1428): its words by action (`card-words.ts`), the same for a
// script's nested calls, "Starting subagent reviewer" while a spawn runs, and its
// summary ("3 subagent calls"); a call that names a subagent (or main) shows its name, which opens the conversation the
// call resolved (its result's details keep it, whoever has the name later) in place of the main conversation's (the
// host's `useOpenConversation`); plain text while the call runs, for a result that keeps none, or where no host opens
// conversations.

import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { useMessages } from "@earendil-works/p4/v1/web";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import { type ToolCall, type ToolCard, useOpenConversation } from "@earendil-works/p4/v1/web/transcript";
import { wordsOf } from "./card-words.ts";
import { messages } from "./messages.ts";
import styles from "./subagents.module.css";

/** The subagent tool's card (see the file's head). */
export const subagentCard: ToolCard = {
	describe: (call) => {
		const { verb, name } = wordsOf(call);
		return { label: { kind: "agent", verb, object: name } };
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
			{...PANE_OPENS}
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
