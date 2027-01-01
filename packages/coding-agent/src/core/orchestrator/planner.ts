/**
 * Planner: turn a requirement into a validated task graph with a read-only
 * agent session.
 *
 * The planner may explore the repository, but it never edits it. Its JSON
 * output is validated exactly like a hand-written plan file.
 */

import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { Model } from "@earendil-works/pi-ai";
import { getAgentDir } from "../../config.ts";
import { DefaultResourceLoader } from "../resource-loader.ts";
import { createAgentSession } from "../sdk.ts";
import { SessionManager } from "../session-manager.ts";
import { parsePlanJson } from "./plan-file.ts";
import { parsePlannerOutput } from "./planner-output.ts";
import { buildRepositoryOverview } from "./repository-overview.ts";
import type { Plan } from "./types.ts";
import { resolveCommit } from "./worktree.ts";

export interface GeneratePlanOptions {
	repoRoot: string;
	requirement: string;
	model?: Model<any>;
	thinkingLevel?: ThinkingLevel;
	/** Receives short progress lines while the planner explores. */
	onProgress?: (message: string) => void;
	/** Let the planner use read-only tools. Default false; the overview is included instead. */
	explore?: boolean;
}

const PLANNER_TOOLS = ["read", "grep", "find", "ls"];

function plannerPrompt(requirement: string, baseCommit: string, overview: string, explore: boolean): string {
	const exploration = explore
		? [
				"Explore the repository with the read-only tools before deciding.",
				"Do not read more than a few files; if the repository is empty or small, return the plan immediately.",
			]
		: ["Do not use tools. Use the repository overview below; it lists tracked files and key documents."];
	return [
		"Decompose this requirement into a task graph for one git repository.",
		"",
		`Requirement: ${requirement}`,
		`Base commit: ${baseCommit}`,
		"",
		...exploration,
		"",
		"Repository overview:",
		overview,
		"",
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
		"- If a task writes package.json, include package-lock.json in its write scope.",
		"- Use dependencies when one task needs another task's changes.",
		"- Keep the graph small; prefer 2-4 tasks.",
		"- Keep the JSON compact; avoid long prose in titles and summaries.",
		'- Set "contracts" to [] always; external contract checks are not supported yet.',
	].join("\n");
}

/** Generate and validate a plan for one requirement. */
export async function generatePlan(options: GeneratePlanOptions): Promise<Plan> {
	const started = Date.now();
	const baseCommit = await resolveCommit(options.repoRoot, "HEAD");
	const overview = await buildRepositoryOverview(options.repoRoot);
	// Planning needs no project extensions, skills, themes, or AGENTS.md; loading them
	// adds startup time and prompt tokens without improving the plan.
	const resourceLoader = new DefaultResourceLoader({
		cwd: options.repoRoot,
		agentDir: getAgentDir(),
		noExtensions: true,
		noSkills: true,
		noPromptTemplates: true,
		noThemes: true,
		noContextFiles: true,
	});
	await resourceLoader.reload();
	const { session } = await createAgentSession({
		cwd: options.repoRoot,
		tools: options.explore === true ? PLANNER_TOOLS : [],
		sessionManager: SessionManager.inMemory(options.repoRoot),
		resourceLoader,
		model: options.model,
		thinkingLevel: options.thinkingLevel ?? "low",
	});
	const unsubscribe = session.subscribe((event) => {
		if (event.type === "tool_execution_start") options.onProgress?.(`planning: ${event.toolName}`);
	});
	try {
		options.onProgress?.(`planning: request (setup ${Date.now() - started}ms)`);
		await session.prompt(plannerPrompt(options.requirement, baseCommit, overview, options.explore === true));
		const first = session.getLastAssistantText() ?? "";
		try {
			return { ...parsePlanJson(parsePlannerOutput(first), { allowContracts: false }), baseCommit };
		} catch (firstError) {
			const detail = firstError instanceof Error ? firstError.message : String(firstError);
			await session.prompt(
				`Your previous reply could not be used: ${detail}. Return only the JSON object described earlier, with double-quoted keys and no trailing commas or comments.`,
			);
			const second = session.getLastAssistantText() ?? "";
			try {
				return { ...parsePlanJson(parsePlannerOutput(second), { allowContracts: false }), baseCommit };
			} catch (secondError) {
				throw new Error(
					`planner output was invalid after one retry: ${secondError instanceof Error ? secondError.message : String(secondError)}`,
				);
			}
		}
	} finally {
		unsubscribe();
		session.dispose();
	}
}
