// A run's spawn calls (`agentsOfRun`) and each agent's state (`agentState`), as the grouped subagent block reads them:
// direct spawn calls and script-nested ones, a run of only spawns or one with other work or a thought, conversations
// from a nested subject or a result's details, and the live subagent row (busy, idle before its first report, failed,
// stopped, answered) over the call's status.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NO_TIME } from "@earendil-works/pi-roam/v1";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { NestedCall, Run, RunStep, ToolCall } from "@earendil-works/pi-roam/v1/web/transcript";
import { subagentTool } from "../names.ts";
import { agentState, agentsOfRun } from "../run-agents.ts";

const SPAWN = subagentTool("spawn");
const SEND = subagentTool("send");
const SESSION = ids.session("s1");

/** A model call of `name` with `args`. */
function call(name: string, args: Record<string, string>, extra: Partial<ToolCall> = {}): ToolCall {
	return {
		name,
		args: { kind: "object", value: args },
		status: "done",
		session: SESSION,
		toolCall: `t-${args.name ?? "x"}`,
		output: "",
		images: [],
		diagnostics: [],
		...extra,
	};
}

/** A script's nested call. */
function nested(name: string, args: Record<string, string>, extra: Partial<NestedCall> = {}): NestedCall {
	return {
		name,
		args: { kind: "object", value: args },
		status: "done",
		session: SESSION,
		toolCall: `n-${args.name ?? args.to ?? "x"}`,
		depth: 1,
		...extra,
	};
}

const spawn = (name: string, extra: Partial<ToolCall> = {}) => call(SPAWN, { name, task: "t" }, extra);
const step = (each: ToolCall): RunStep => ({ kind: "call", step: each.toolCall, call: each, streaming: false });
const run = (...steps: readonly RunStep[]): Run => ({
	working: false,
	steps,
	startedAt: undefined,
	endedAt: undefined,
});

/** A live subagent row of `run` in A's list. */
function row(run: SubagentRow["run"], lastActivityAt = 100): SubagentRow {
	return {
		conversation: ids.conversation("c1"),
		name: "a",
		model: null,
		location: null,
		run,
		lastActivityAt: ids.epochMs(lastActivityAt),
		forked: false,
	};
}

describe("a run's grouped subagents", () => {
	it("groups direct spawn calls, in order, with the conversation from a result's details", () => {
		const one = spawn("one", { details: { conversation: "c1" } });
		const two = spawn("two", { status: "running", details: { conversation: "c2" } });
		const found = agentsOfRun(run(step(one), step(two)));
		assert.deepEqual(found?.onlyAgents, true);
		assert.deepEqual(
			found?.agents.map(({ name, conversation, status }) => ({ name, conversation, status })),
			[
				{ name: "one", conversation: "c1", status: "done" },
				{ name: "two", conversation: "c2", status: "running" },
			],
		);
	});

	it("groups a script's spawn calls, taking each conversation from its subject, and onlyAgents when it did nothing else", () => {
		const script = call(
			"codemode",
			{},
			{
				toolCall: "s1",
				calls: [
					nested(SPAWN, { name: "one" }, { subject: { conversation: "c1" } }),
					nested(SPAWN, { name: "two" }, { subject: { conversation: "c2" } }),
				],
			},
		);
		const found = agentsOfRun(run(step(script)));
		assert.deepEqual(found?.onlyAgents, true);
		assert.deepEqual(
			found?.agents.map(({ name, conversation }) => ({ name, conversation })),
			[
				{ name: "one", conversation: "c1" },
				{ name: "two", conversation: "c2" },
			],
		);
	});

	it("keeps the built-in line beside the group when a script did other calls or the run had a thought", () => {
		const mixedScript = call(
			"codemode",
			{},
			{
				toolCall: "s1",
				calls: [
					nested(SPAWN, { name: "one" }, { subject: { conversation: "c1" } }),
					nested(SEND, { to: "one" }, {}),
				],
			},
		);
		const mixed = agentsOfRun(run(step(mixedScript)));
		assert.deepEqual(mixed?.onlyAgents, false);
		assert.deepEqual(
			mixed?.agents.map(({ name }) => name),
			["one"],
		);
		const thought: RunStep = { kind: "thought", step: "t:1", text: "think", streaming: false };
		const withThought = agentsOfRun(run(thought, step(spawn("one"))));
		assert.deepEqual(withThought?.onlyAgents, false);
		assert.equal(withThought?.agents.length, 1);
	});

	it("finds no group in a run without spawn calls", () => {
		assert.equal(agentsOfRun(run(step(call("read", { path: "notes.md" })))), undefined);
		assert.equal(agentsOfRun(run()), undefined);
	});
});

describe("a subagent's grouped state", () => {
	it("reads the live row over the call's status, including the idle-before-first-report start", () => {
		assert.equal(agentState("done", row({ kind: "busy" })), "working");
		assert.equal(agentState("done", row({ kind: "idle" }, Number(NO_TIME))), "working");
		assert.equal(agentState("done", row({ kind: "idle" }, 100)), "done");
		assert.equal(agentState("done", row({ kind: "failed", reason: "x" })), "failed");
		assert.equal(agentState("done", row({ kind: "stopped" })), "stopped");
	});

	it("falls back to the call's status without a live row", () => {
		assert.equal(agentState("pending", undefined), "working");
		assert.equal(agentState("running", undefined), "working");
		assert.equal(agentState("parked", undefined), "working");
		assert.equal(agentState("done", undefined), "done");
		assert.equal(agentState("error", undefined), "failed");
		assert.equal(agentState("interrupted", undefined), "failed");
		assert.equal(agentState("cancelled", undefined), "stopped");
	});
});
