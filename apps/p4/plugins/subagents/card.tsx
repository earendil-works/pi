// The `subagent` tool's card (target §18 "Tool cards").
// Its result, in place after the call, says what the call did to which subagent ("Messaged [plus-menu]"): a lone name
// would say neither what happened nor that it opens. The subagent's chip opens the conversation the call resolved (its
// result's details keep it), whoever has the name later.

import { Chip } from "@earendil-works/elanor-react";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { SmartToyIcon, useMessages, useMessageText } from "@earendil-works/p4/v1/web";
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
	result: SubagentResult,
};

/**
 * What a call did to the subagent it names: its verb, then the subagent's chip, a button opening its transcript where
 * the host can and the call resolved one (else a plain chip: a call still starting, a host that opens none).
 */
function SubagentResult({ call }: { readonly call: ToolCall }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const open = useOpenConversation();
	const { verb, name, spawn } = wordsOf(call);
	if (name === undefined) return null;
	const conversation = resolved(call);
	const label = (
		<>
			<Chip.Icon>
				<SmartToyIcon />
			</Chip.Icon>
			<Chip.Label>{name}</Chip.Label>
		</>
	);
	return (
		<div className={styles.cardResult} data-subagent-card={name}>
			<span>{text(spawn && call.status === "running" ? messages.message("spawning") : verb)}</span>
			{open === undefined || conversation === undefined ? (
				<Chip.Root density="compact" variant="soft">
					{label}
				</Chip.Root>
			) : (
				<Chip.Root
					aria-label={t("openAgent", name)}
					data-subagent-card-open={name}
					density="compact"
					render={<button onClick={() => open(conversation)} type="button" />}
					variant="soft"
				>
					{label}
				</Chip.Root>
			)}
		</div>
	);
}

/** The conversation the call resolved, from its result's details (none while it runs). */
function resolved(call: ToolCall): ConversationKey | undefined {
	// Stored with the result: read as unknown.
	const conversation = (call.details as { readonly conversation?: unknown } | null | undefined)?.conversation;
	return typeof conversation === "string" ? (conversation as ConversationKey) : undefined;
}
