// The `subagent` tool's card (target §18 "Tool cards").
// A spawn's result, in place after the call, says what it made ("Spawned [plus-menu]"): a lone name would say neither
// what happened nor that it opens. The other actions (send, answer, configure, stop, archive) name their subagent in
// the run's line alone: a script archiving twelve put twelve rows under its line. The subagent's chip opens the conversation the call resolved (its
// result's details keep it), whoever has the name later: in its tab (the host's opener, as the summary's list opens
// it). A settled script's calls keep no
// details: their chips find the subagent by its name, the one not archived that has it now.

import { Chip } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { SmartToyIcon, useMessages, useMessageText } from "@earendil-works/p4/v1/web";
import { useSessionAgent } from "@earendil-works/p4/v1/web/sessions";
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
	hasResult: (call) => {
		const { name, spawn } = wordsOf(call);
		return spawn && name !== undefined;
	},
	result: SubagentResult,
};

/**
 * What a call did to the subagent it names: its verb, then the subagent's chip, a button opening it where the host can
 * and the conversation is known (else a plain chip: a call still starting, a host that opens none). A call a settled
 * script made keeps no details (Durable lists a script's calls without them): its subagent is found by its name.
 */
function SubagentResult({ call }: { readonly call: ToolCall }) {
	const text = useMessageText();
	const { verb, name, spawn } = wordsOf(call);
	if (name === undefined) return null;
	const conversation = resolved(call);
	return (
		<div className={styles.cardResult} data-subagent-card={name}>
			<span>{text(spawn && call.status === "running" ? messages.message("spawning") : verb)}</span>
			{conversation === undefined && call.subject !== undefined ? (
				<NamedChip name={name} session={call.session} />
			) : (
				<SubagentChip conversation={conversation} name={name} />
			)}
		</div>
	);
}

/** What a script's call's chip reads of A: its subagents not archived (one hold the page shares). */
const NAMED_READ = ["subagents"] as const;

/**
 * The chip of a settled script's call: the subagent now named `name` (names are unique among those not archived);
 * plain while A loads, or once none has the name (archived since, its name gone).
 */
function NamedChip({ session, name }: { readonly session: SessionId; readonly name: string }) {
	const hold = useSessionAgent(session, NAMED_READ);
	const conversation =
		hold.kind === "ready" ? hold.held.data.subagents.rows.find((row) => row.name === name)?.conversation : undefined;
	return <SubagentChip conversation={conversation} name={name} />;
}

/**
 * A subagent's chip: a robot and its name, a button opening its subagent's tab where the host opens subagents and
 * `conversation` is known.
 */
function SubagentChip({
	name,
	conversation,
}: {
	readonly name: string;
	readonly conversation: ConversationKey | undefined;
}) {
	const { t } = useMessages(messages);
	const open = useOpenConversation();
	const label = (
		<>
			<Chip.Icon>
				<SmartToyIcon />
			</Chip.Icon>
			<Chip.Label>{name}</Chip.Label>
		</>
	);
	return open === undefined || conversation === undefined ? (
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
	);
}

/** The conversation the call resolved, from its result's details (none while it runs). */
function resolved(call: ToolCall): ConversationKey | undefined {
	// Stored with the result: read as unknown.
	const conversation = (call.details as { readonly conversation?: unknown } | null | undefined)?.conversation;
	return typeof conversation === "string" ? (conversation as ConversationKey) : undefined;
}
