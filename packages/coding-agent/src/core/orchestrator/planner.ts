/**
 * Planner: turn a requirement into a validated task graph with a read-only
 * agent session.
 *
 * The planner may explore the repository, but it never edits it. Its JSON
 * output is validated exactly like a hand-written plan file.
 */

import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { Model } from "@earendil-works/pi-ai";
import { createAgentSession } from "../sdk.ts";
import { SessionManager } from "../session-manager.ts";
import { parsePlanJson } from "./plan-file.ts";
import type { Plan } from "./types.ts";
import { resolveCommit } from "./worktree.ts";

export interface GeneratePlanOptions {
	repoRoot: string;
	requirement: string;
	model?: Model<any>;
	thinkingLevel?: ThinkingLevel;
}

const PLANNER_TOOLS = ["read", "grep", "find", "ls"];

function plannerPrompt(requirement: string, baseCommit: string): string {
	return [
		"Decompose this requirement into a task graph for one git repository.",
		"",
		`Requirement: ${requirement}`,
		`Base commit: ${baseCommit}`,
		"",
		"Explore the repository with the read-only tools before deciding.",
		"Return only a JSON object, no markdown and no prose, with this shape:",
		"{",
		'  "id": "plan-<short-name>",',
		'  "requirement": "<the requirement>",',
		'  "baseCommit": "<base commit>",',
		'  "policyVersion": 1,',
		'  "tasks": [',
		"    {",
		'      "id": "<short-kebab-id>",',
		'      "kind": "implement",',
		'      "title": "<what this task does>",',
		'      "dependsOn": ["<task id>"],',
		'      "writeScope": ["<repo-relative path>"],',
		'      "acceptance": {',
		'        "commands": [{ "name": "test", "command": "<command>", "timeoutMs": 600000 }],',
		'        "contracts": [],',
		'        "protectedPaths": [],',
		'        "flakyReruns": 0',
		"      },",
		'      "budget": { "maxMinutes": 30, "maxTurns": 50, "maxCostUsd": 5 }',
		"    }",
		"  ]",
		"}",
		"",
		"Rules:",
		"- Write scopes of tasks that may run in parallel must not overlap.",
		"- Every implement task needs a write scope and at least one acceptance command.",
		"- Use dependencies when one task needs another task's changes.",
		"- Keep the graph small; prefer 2-6 tasks.",
	].join("\n");
}

function extractJsonObject(text: string): unknown {
	const start = text.indexOf("{");
	const end = text.lastIndexOf("}");
	if (start === -1 || end <= start) throw new Error("the planner did not return a JSON object");
	return JSON.parse(text.slice(start, end + 1));
}

/** Generate and validate a plan for one requirement. */
export async function generatePlan(options: GeneratePlanOptions): Promise<Plan> {
	const baseCommit = await resolveCommit(options.repoRoot, "HEAD");
	const { session } = await createAgentSession({
		cwd: options.repoRoot,
		tools: PLANNER_TOOLS,
		sessionManager: SessionManager.inMemory(options.repoRoot),
		model: options.model,
		thinkingLevel: options.thinkingLevel,
	});
	let text: string;
	try {
		await session.prompt(plannerPrompt(options.requirement, baseCommit));
		text = session.getLastAssistantText() ?? "";
	} finally {
		session.dispose();
	}
	return { ...parsePlanJson(extractJsonObject(text)), baseCommit };
}
