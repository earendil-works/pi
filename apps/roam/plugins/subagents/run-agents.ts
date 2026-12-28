// What a run's spawn calls made (`agentsOfRun`) and each agent's state (`agentState`), as the grouped subagent block
// reads them: direct spawn calls and script-nested ones, conversations from a nested subject or a result's details,
// and the live subagent row in A's list over the call's status (a spawn that answered at once still works until the
// agent itself is done).

import { NO_TIME } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import type { CallStatus, CardCall, NestedCall, Run, ToolCall } from "@earendil-works/pi-roam/v1/web/transcript";
import { wordsOf } from "./card-words.ts";
import { subagentTool } from "./names.ts";

const SPAWN = subagentTool("spawn");

/** One subagent a run started, from its spawn call. */
export type RunAgent = {
	readonly key: string;
	readonly name: string | undefined;
	readonly conversation: ConversationKey | undefined;
	readonly status: CallStatus;
};

/** The subagents a run started; `onlyAgents`: the run's calls are spawns and scripts that made only spawns. */
export type RunAgents = { readonly agents: readonly RunAgent[]; readonly onlyAgents: boolean };

/** What a run's spawn calls made, in their order; none when it made none. */
export function agentsOfRun(run: Run): RunAgents | undefined {
	const agents: RunAgent[] = [];
	let onlyAgents = true;
	for (const step of run.steps) {
		if (step.kind !== "call") {
			onlyAgents = false;
			continue;
		}
		const call = step.call;
		if (call.name === SPAWN) {
			agents.push(agentOf(call, call.toolCall));
			continue;
		}
		const nested = call.calls ?? [];
		const spawns = nested.filter((each) => each.name === SPAWN);
		if (spawns.length !== nested.length) onlyAgents = false;
		for (const spawn of spawns) agents.push(agentOf(spawn, spawn.toolCall));
	}
	return agents.length === 0 ? undefined : { agents, onlyAgents };
}

/** One spawn call's subagent: the name it was given, its conversation once known, its call's status. */
function agentOf(call: NestedCall | ToolCall, key: string): RunAgent {
	return {
		key,
		name: wordsOf(call).name,
		conversation: conversationOf(call),
		status: call.status,
	};
}

/** The conversation a call resolved: a script's nested call's subject, or a result's details. */
function conversationOf(call: Pick<CardCall, "subject"> & { readonly details?: unknown }): ConversationKey | undefined {
	const subject = call.subject;
	if (typeof subject?.conversation === "string") return subject.conversation as ConversationKey;
	const details = call.details;
	if (details === null || typeof details !== "object" || Array.isArray(details)) return undefined;
	const conversation = (details as { readonly conversation?: unknown }).conversation;
	return typeof conversation === "string" ? (conversation as ConversationKey) : undefined;
}

/** A subagent's state: its live row's while A lists it, else what its spawn call came to. */
export type AgentState = "working" | "done" | "failed" | "stopped";

export function agentState(status: CallStatus, row: SubagentRow | undefined): AgentState {
	if (row !== undefined) {
		switch (row.run.kind) {
			case "busy":
				return "working";
			case "failed":
				return "failed";
			case "stopped":
				return "stopped";
			case "idle":
				return row.lastActivityAt === NO_TIME ? "working" : "done";
		}
	}
	switch (status) {
		case "pending":
		case "running":
		case "parked":
			return "working";
		case "error":
		case "interrupted":
			return "failed";
		case "cancelled":
			return "stopped";
		case "done":
			return "done";
	}
}

/** The live row of `agent`, by its conversation when known, else by its current name. */
export function agentRow(agent: RunAgent, rows: readonly SubagentRow[] | undefined): SubagentRow | undefined {
	if (rows === undefined) return undefined;
	if (agent.conversation !== undefined) {
		const same = rows.find((row) => row.conversation === agent.conversation);
		if (same !== undefined) return same;
	}
	return agent.name === undefined ? undefined : rows.find((row) => row.name === agent.name);
}
