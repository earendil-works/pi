// A run that started subagents as one grouped block in the transcript (in place of its built-in run line when it did
// nothing but start them): a summary of their names and state, expandable to each agent's start and finish. The calls
// and their state come from the run's steps (`RunStep`); while a subagent still works, its live row in A's subagents
// list tells (`run-agents.ts`), so a spawn that answered at once (`wait: false`) stays working until the agent itself is
// done.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ChevronRightIcon, SmartToyIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { type RunLineProps, useOpenConversation } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, type RefCallback, useMemo, useState, useSyncExternalStore } from "react";
import { messages } from "./messages.ts";
import styles from "./run.module.css";
import { type AgentState, agentRow, agentState, agentsOfRun, type RunAgent } from "./run-agents.ts";

const SUBAGENTS_READ = ["subagents"] as const;

export { type AgentState, agentState, agentsOfRun, type RunAgent } from "./run-agents.ts";

/**
 * The run's line, grouped for subagents: a run that only started subagents draws the group in place of its built-in
 * line; one that did other work too keeps its built-in line and draws the group under it.
 */
export function SubagentRunLine({ session, run, root, children }: RunLineProps): ReactNode {
	const snapshot = useSyncExternalStore(run.subscribe, run.get);
	const found = useMemo(() => agentsOfRun(snapshot), [snapshot]);
	if (found === undefined) return children;
	if (found.onlyAgents) return <SubagentGroup agents={found.agents} root={root} session={session} />;
	return (
		<>
			{children}
			<SubagentGroup agents={found.agents} session={session} />
		</>
	);
}

type ShownAgent = RunAgent & { readonly shownName: string; readonly state: AgentState };

/** The group block: its header toggles the agents' start and finish lines. */
function SubagentGroup({
	agents,
	session,
	root,
}: {
	readonly agents: readonly RunAgent[];
	readonly session: SessionId;
	readonly root?: RefCallback<HTMLElement>;
}) {
	const { t } = useMessages(messages);
	const openConversation = useOpenConversation();
	const hold = useSessionAgent(session, SUBAGENTS_READ);
	const [expanded, setExpanded] = useState(true);
	const rows = hold.kind === "ready" ? hold.held.data.subagents.rows : undefined;
	const shown: readonly ShownAgent[] = agents.map((agent) => {
		const live = agentRow(agent, rows);
		return {
			...agent,
			// A settled script keeps no details: its agent's live row names the conversation by its name.
			conversation: agent.conversation ?? live?.conversation,
			shownName: agent.name ?? t("tabTitle"),
			state: agentState(agent.status, live),
		};
	});
	const working = shown.some((agent) => agent.state === "working");
	const names = t(
		"listNames",
		shown.map((agent) => agent.shownName),
	);
	const summary = working ? t("groupWorking", names) : t("groupFinished", names);
	const events = [
		...shown.map((agent) => ({ kind: "started" as const, agent })),
		...shown.flatMap((agent) => (agent.state === "working" ? [] : [{ kind: agent.state, agent }])),
	];
	return (
		<div className={styles.group} data-state={working ? "working" : "done"} data-subagent-run="" ref={root}>
			<button
				aria-expanded={expanded}
				className={styles.header}
				data-subagent-run-header=""
				onClick={() => setExpanded((was) => !was)}
				type="button"
			>
				<span aria-hidden className={styles.icons}>
					{shown.map((agent) => (
						<SmartToyIcon key={agent.key} />
					))}
				</span>
				<span className={styles.summary} data-subagent-run-summary="">
					{summary}
				</span>
				<ChevronRightIcon aria-hidden className={styles.chevron} />
			</button>
			{expanded ? (
				<ul className={styles.list} data-subagent-run-list="">
					{events.map(({ kind, agent }) => (
						<AgentEvent agent={agent} event={kind} key={`${kind}:${agent.key}`} onOpen={openConversation} />
					))}
				</ul>
			) : null}
		</div>
	);
}

/** One line of the group: a subagent's start or end, opening its conversation where the host opens subagents. */
function AgentEvent({
	agent,
	event,
	onOpen,
}: {
	readonly agent: ShownAgent;
	readonly event: "started" | AgentState;
	readonly onOpen: ReturnType<typeof useOpenConversation>;
}) {
	const { t } = useMessages(messages);
	const text =
		event === "started"
			? t("startedWorking", agent.shownName)
			: event === "done"
				? t("finishedAgent", agent.shownName)
				: event === "failed"
					? t("failedAgent", agent.shownName)
					: t("agentStopped", agent.shownName);
	const content = (
		<>
			<SmartToyIcon aria-hidden />
			<span>{text}</span>
		</>
	);
	const attrs = {
		className: styles.event,
		"data-event": event,
		"data-subagent-run-agent": agent.shownName,
	} as const;
	const conversation = agent.conversation;
	const open = onOpen === undefined || conversation === undefined ? undefined : () => onOpen(conversation);
	return (
		<li>
			{open === undefined ? (
				<span {...attrs}>{content}</span>
			) : (
				<button
					{...attrs}
					aria-label={t("openAgent", agent.shownName)}
					data-subagent-card-open={agent.shownName}
					onClick={open}
					type="button"
				>
					{content}
				</button>
			)}
		</li>
	);
}
