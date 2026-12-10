// The `subagent` tool's card (target §18 "Tool cards"; ERNDL-1428): its words by action ("Started subagent reviewer",
// "Messaged main", "Stopped tests", "Listed subagents"), "Starting subagent reviewer" while a spawn runs, and its
// summary ("3 subagent calls"); a call that names a subagent shows its name, which opens its transcript in place of the
// main conversation's (the host's `useOpenConversation`; plain text where no host opens conversations, or for a name
// the session's registry doesn't hold).

import type { MessageData } from "@earendil-works/p4/v1";
import {
	type CardCall,
	type ToolCall,
	type ToolCard,
	useMessages,
	useOpenConversation,
} from "@earendil-works/p4/v1/web";
import { useAgents } from "./agents.ts";
import { messages } from "./messages.ts";
import { MAIN_NAME } from "./names.ts";
import styles from "./subagents.module.css";

/** The card's words for a call's action, and the agent it names (none: `list`). */
function wordsOf(call: CardCall): {
	readonly verb: MessageData;
	readonly name: string | undefined;
	readonly spawn: boolean;
} {
	// A call's arguments as the model wrote them (a cut text in a settled script's list): read, never trusted.
	const args = call.args.kind === "object" ? call.args.value : {};
	const name = typeof args.name === "string" ? args.name : typeof args.to === "string" ? args.to : undefined;
	switch (args.action) {
		case "spawn":
			return { verb: messages.message("spawned"), name, spawn: true };
		case "send":
			return { verb: messages.message("messaged"), name, spawn: false };
		case "answer":
			return { verb: messages.message("asked"), name, spawn: false };
		case "configure":
			return { verb: messages.message("configured"), name, spawn: false };
		case "stop":
			return { verb: messages.message("stoppedAgent"), name, spawn: false };
		default:
			return { verb: messages.message("listed"), name: undefined, spawn: false };
	}
}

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
	const conversation =
		name === MAIN_NAME ? agents?.main : [...(agents?.named ?? [])].find(([, row]) => row.name === name)?.[0];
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
