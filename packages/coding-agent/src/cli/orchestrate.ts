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
import { loadPlanFile } from "../core/orchestrator/plan-file.ts";
import { generatePlan } from "../core/orchestrator/planner.ts";
import {
	createInitialCommit,
	findRepositoryRoot,
	hasCommits,
	initializeRepository,
} from "../core/orchestrator/repository.ts";
import { runPlan } from "../core/orchestrator/scheduler.ts";
import { createRepositoryVerifier } from "../core/orchestrator/session-verifier.ts";
import { createSessionWorker } from "../core/orchestrator/session-worker.ts";
import { openPlanState } from "../core/orchestrator/state.ts";
import { type OrchestratorSnapshot, OrchestratorStore } from "../core/orchestrator/store.ts";
import { type OrchestrateCommand, parseOrchestrateArgs } from "./orchestrate-args.ts";

function defaultStateDir(repoRoot: string): string {
	return join(repoRoot, ".pi", "orchestrator");
}

async function prepareRepository(dir: string, init: boolean): Promise<string> {
	const root = await findRepositoryRoot(dir);
	if (root === undefined) {
		if (!init) throw new Error("not a git repository. Run `git init` and commit, or pass --init.");
		return initializeRepository(dir);
	}
	if (!(await hasCommits(root))) {
		if (!init) throw new Error("the git repository has no commits. Create one, or pass --init.");
		await createInitialCommit(root);
	}
	return root;
}

function formatStatus(snapshot: OrchestratorSnapshot): string {
	const lines: string[] = [];
	for (const [taskId, status] of Object.entries(snapshot.tasks)) {
		switch (status.kind) {
			case "blocked":
				lines.push(`  ${taskId}: blocked (on ${status.on.join(", ")})`);
				break;
			case "running":
				lines.push(`  ${taskId}: running (${status.attemptId})`);
				break;
			case "verifying":
				lines.push(`  ${taskId}: verifying (${status.attemptId})`);
				break;
			case "needs-person":
				lines.push(`  ${taskId}: needs-person - ${status.question.text}`);
				break;
			case "done":
				lines.push(`  ${taskId}: done (${status.commit.slice(0, 8)})`);
				break;
			case "failed":
				lines.push(`  ${taskId}: failed - ${status.reason.kind}: ${status.reason.detail}`);
				break;
			case "cancelled":
				lines.push(`  ${taskId}: cancelled - ${status.reason}`);
				break;
			case "ready":
				lines.push(`  ${taskId}: ready`);
				break;
		}
	}
	for (const [attemptId, attempt] of Object.entries(snapshot.attempts)) {
		lines.push(`  attempt ${attemptId}: ${attempt.status.kind}`);
	}
	return lines.join("\n");
}

async function planCommand(command: Extract<OrchestrateCommand, { kind: "plan" }>): Promise<void> {
	const repoRoot = await prepareRepository(process.cwd(), command.init ?? false);
	const plan = await generatePlan({ repoRoot, requirement: command.requirement });
	const outPath = command.outPath ?? join(command.stateDir ?? defaultStateDir(repoRoot), "plan.json");
	mkdirSync(dirname(outPath), { recursive: true });
	writeFileSync(outPath, `${JSON.stringify(plan, null, 2)}\n`);
	console.log(`Wrote plan with ${plan.tasks.length} tasks to ${outPath}`);
}

async function runCommand(command: Extract<OrchestrateCommand, { kind: "run" }>): Promise<void> {
	const repoRoot = await prepareRepository(process.cwd(), command.init ?? false);
	const stateDir = command.stateDir ?? defaultStateDir(repoRoot);
	const planPath = command.planPath ?? join(stateDir, "plan.json");
	const plan = await loadPlanFile(planPath, repoRoot);
	const store = openPlanState(stateDir, plan);
	if (store.archivedPath !== undefined) {
		console.error(`Archived previous orchestration state to ${store.archivedPath}`);
	}
	const artifacts = ArtifactStore.open(join(stateDir, "artifacts"));
	const worktreesDir = join(stateDir, "worktrees");

	await runPlan({
		plan,
		store: store.store,
		worker: createSessionWorker({
			repoRoot,
			worktreesDir,
			planId: plan.id,
			baseCommit: plan.baseCommit,
			keepWorktrees: command.keepWorktrees,
		}),
		verifier: createRepositoryVerifier({
			repoRoot,
			worktreesDir,
			planId: plan.id,
			baseCommit: plan.baseCommit,
			artifacts,
			keepWorktrees: command.keepWorktrees,
		}),
		maxWorkers: command.maxWorkers,
		maxRetries: command.maxRetries,
		retryFailed: command.retryFailed,
		retryTasks: command.retryTasks,
		onTaskStatus: (taskId, status) => console.error(`[${taskId}] ${status.kind}`),
		onWorkerProgress: (taskId, message) => console.error(`[${taskId}] ${message}`),
	});

	const snapshot = store.store.snapshot();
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
				const repoRoot = await prepareRepository(process.cwd(), false);
				const plan = await loadPlanFile(parsed.planPath, repoRoot);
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
  pi orchestrate plan --requirement "<text>" [--out plan.json] [--init]
  pi orchestrate validate <plan.json>
  pi orchestrate run [--plan plan.json] [--state <dir>] [--workers N] [--retries N] [--retry-failed] [--retry-task <id>] [--keep-worktrees] [--init]
  pi orchestrate status [--state <dir>]

--init initializes a git repository and an empty first commit when needed.`);
}
