/**
 * `pi orchestrate` commands: validate a plan, generate one, run it, or show
 * status.
 *
 * A run executes every task in a real worker session and verifies each
 * reported commit in a detached worktree.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import chalk from "chalk";
import { ArtifactStore } from "../core/orchestrator/artifacts.ts";
import { loadPlanFile, parsePlanJson } from "../core/orchestrator/plan-file.ts";
import { runPlan } from "../core/orchestrator/scheduler.ts";
import { createRepositoryVerifier } from "../core/orchestrator/session-verifier.ts";
import { createSessionWorker } from "../core/orchestrator/session-worker.ts";
import { type OrchestratorSnapshot, OrchestratorStore } from "../core/orchestrator/store.ts";
import { resolveCommit } from "../core/orchestrator/worktree.ts";
import { createAgentSession } from "../core/sdk.ts";
import { SessionManager } from "../core/session-manager.ts";
import { type OrchestrateCommand, parseOrchestrateArgs } from "./orchestrate-args.ts";

function defaultStateDir(repoRoot: string): string {
	return join(repoRoot, ".pi", "orchestrator");
}

function formatStatus(snapshot: OrchestratorSnapshot): string {
	const lines: string[] = [];
	for (const [taskId, status] of Object.entries(snapshot.tasks)) {
		lines.push(`  ${taskId}: ${status.kind}`);
	}
	for (const [attemptId, attempt] of Object.entries(snapshot.attempts)) {
		lines.push(`  attempt ${attemptId}: ${attempt.status.kind}`);
	}
	return lines.join("\n");
}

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

async function planCommand(command: Extract<OrchestrateCommand, { kind: "plan" }>): Promise<void> {
	const repoRoot = process.cwd();
	const baseCommit = await resolveCommit(repoRoot, "HEAD");
	const { session } = await createAgentSession({
		cwd: repoRoot,
		tools: ["read", "grep", "find", "ls"],
		sessionManager: SessionManager.inMemory(repoRoot),
	});
	let text: string;
	try {
		await session.prompt(plannerPrompt(command.requirement, baseCommit));
		text = session.getLastAssistantText() ?? "";
	} finally {
		session.dispose();
	}
	const plan = { ...parsePlanJson(extractJsonObject(text)), baseCommit };
	const outPath = command.outPath ?? join(command.stateDir ?? defaultStateDir(repoRoot), "plan.json");
	mkdirSync(dirname(outPath), { recursive: true });
	writeFileSync(outPath, `${JSON.stringify(plan, null, 2)}\n`);
	console.log(`Wrote plan with ${plan.tasks.length} tasks to ${outPath}`);
}

async function runCommand(command: Extract<OrchestrateCommand, { kind: "run" }>): Promise<void> {
	const repoRoot = process.cwd();
	const stateDir = command.stateDir ?? defaultStateDir(repoRoot);
	const planPath = command.planPath ?? join(stateDir, "plan.json");
	const plan = await loadPlanFile(planPath, repoRoot);
	const store = OrchestratorStore.open(join(stateDir, "state.jsonl"));
	const artifacts = ArtifactStore.open(join(stateDir, "artifacts"));
	const worktreesDir = join(stateDir, "worktrees");

	await runPlan({
		plan,
		store,
		worker: createSessionWorker({
			repoRoot,
			worktreesDir,
			baseCommit: plan.baseCommit,
			keepWorktrees: command.keepWorktrees,
		}),
		verifier: createRepositoryVerifier({
			repoRoot,
			worktreesDir,
			baseCommit: plan.baseCommit,
			artifacts,
			keepWorktrees: command.keepWorktrees,
		}),
		maxWorkers: command.maxWorkers,
		maxRetries: command.maxRetries,
	});

	const snapshot = store.snapshot();
	console.log(formatStatus(snapshot));
	if (Object.values(snapshot.tasks).some((status) => status.kind === "failed")) {
		process.exitCode = 1;
	}
}

/** Handle `pi orchestrate ...`. Returns false when the arguments are not this command. */
export async function runOrchestrateCommand(args: string[]): Promise<boolean> {
	if (args[0] !== "orchestrate") return false;
	const parsed = parseOrchestrateArgs(args.slice(1));
	if (parsed.kind === "error") {
		console.error(chalk.red(`Error: ${parsed.message}`));
		printOrchestrateHelp();
		process.exitCode = 2;
		return true;
	}

	try {
		switch (parsed.kind) {
			case "help":
				printOrchestrateHelp();
				return true;
			case "validate": {
				const plan = await loadPlanFile(parsed.planPath, process.cwd());
				console.log(`Plan ${plan.id} is valid: ${plan.tasks.length} tasks at ${plan.baseCommit}`);
				return true;
			}
			case "plan":
				await planCommand(parsed);
				return true;
			case "run":
				await runCommand(parsed);
				return true;
			case "status": {
				const stateDir = parsed.stateDir ?? defaultStateDir(process.cwd());
				const store = OrchestratorStore.open(join(stateDir, "state.jsonl"));
				if (store.entryCount === 0) {
					console.log(`No orchestration state in ${stateDir}`);
					return true;
				}
				console.log(formatStatus(store.snapshot()));
				return true;
			}
		}
	} catch (error) {
		console.error(chalk.red(`Error: ${error instanceof Error ? error.message : String(error)}`));
		process.exitCode = 1;
		return true;
	}
}

export function printOrchestrateHelp(): void {
	console.log(`Usage:
  pi orchestrate plan --requirement "<text>" [--out plan.json]
  pi orchestrate validate <plan.json>
  pi orchestrate run [--plan plan.json] [--state <dir>] [--workers N] [--retries N] [--keep-worktrees]
  pi orchestrate status [--state <dir>]`);
}
