// The `subagent` tool's card (target §18 "Tool cards"; ERNDL-1428): its words by action (`card-words.ts`), the same for a
// script's nested calls, "Starting subagent reviewer" while a spawn runs, and its
// summary ("3 subagent calls"); a call that names a subagent shows its name, which opens its transcript in place of the
// main conversation's (the host's `useOpenConversation`). A spawn opens the conversation it made (its result's
// details keep it); another call the one its name names in the registry, plain text where that name is ambiguous (an
// archived subagent and a later one share it) or unknown, or where no host opens conversations.

import type { ConversationKey } from "@earendil-works/p4/v1";
import { type ToolCall, type ToolCard, useMessages, useOpenConversation } from "@earendil-works/p4/v1/web";
import { type Agents, useAgents } from "./agents.ts";
import { wordsOf } from "./card-words.ts";
import { messages } from "./messages.ts";
import { MAIN_NAME } from "./names.ts";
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
	Result: SubagentName,
};

/** The subagent a call names, opening its transcript where the host can. */
function SubagentName({ call }: { readonly call: ToolCall }) {
	const { t } = useMessages(messages);
	const open = useOpenConversation();
	const agents = useAgents(call.session);
	const { name } = wordsOf(call);
	if (name === undefined) return null;
	const conversation = made(call) ?? (name === MAIN_NAME ? agents?.main : namedOnce(agents, name));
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

/** The conversation a spawn made, from its result's details (an older result keeps none). */
function made(call: ToolCall): ConversationKey | undefined {
	const details = call.details;
	if (typeof details !== "object" || details === null || Array.isArray(details)) return undefined;
	return typeof details.conversation === "string" ? (details.conversation as ConversationKey) : undefined;
}

/** The one conversation the registry names `name`; none when no subagent or several (archived ones) have it. */
function namedOnce(agents: Agents | undefined, name: string): ConversationKey | undefined {
	const holders = [...(agents?.named ?? [])].filter(([, row]) => row.name === name);
	return holders.length === 1 ? holders[0]![0] : undefined;
}
