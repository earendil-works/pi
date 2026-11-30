/**
 * `/orchestrate <requirement>`: plan a requirement, ask for confirmation,
 * run the tasks in worker sessions, and report the result.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionCommandContext } from "../../core/extensions/types.ts";
import { ArtifactStore } from "../../core/orchestrator/artifacts.ts";
import { generatePlan } from "../../core/orchestrator/planner.ts";
import {
	createInitialCommit,
	findRepositoryRoot,
	hasCommits,
	initializeRepository,
} from "../../core/orchestrator/repository.ts";
import { runPlan } from "../../core/orchestrator/scheduler.ts";
import { createRepositoryVerifier } from "../../core/orchestrator/session-verifier.ts";
import { createSessionWorker } from "../../core/orchestrator/session-worker.ts";
import { type OrchestratorSnapshot, OrchestratorStore } from "../../core/orchestrator/store.ts";

function describePlan(plan: {
	tasks: Array<{ id: string; title: string; dependsOn: string[]; writeScope: string[] }>;
}): string {
	return plan.tasks
		.map((task) => {
			const deps = task.dependsOn.length > 0 ? ` (after ${task.dependsOn.join(", ")})` : "";
			return `- ${task.id}: ${task.title}${deps} [${task.writeScope.join(", ") || "read-only"}]`;
		})
		.join("\n");
}

function summarize(snapshot: OrchestratorSnapshot): {
	done: number;
	failed: number;
	waiting: number;
	cancelled: number;
	branches: string[];
} {
	const statuses = Object.values(snapshot.tasks);
	const branches = Object.entries(snapshot.tasks)
		.filter(([, status]) => status.kind === "done")
		.map(([taskId]) => {
			const attempts = Object.entries(snapshot.attempts).filter(([, attempt]) => attempt.taskId === taskId);
			const last = attempts.at(-1);
			return last === undefined ? taskId : `agent/${last[0]}`;
		});
	return {
		done: statuses.filter((status) => status.kind === "done").length,
		failed: statuses.filter((status) => status.kind === "failed").length,
		waiting: statuses.filter((status) => status.kind === "needs-person").length,
		cancelled: statuses.filter((status) => status.kind === "cancelled").length,
		branches,
	};
}

async function orchestrate(requirement: string, ctx: ExtensionCommandContext): Promise<void> {
	ctx.ui.setStatus("orchestrator", "checking repository");
	let repoRoot: string;
	try {
		repoRoot = (await findRepositoryRoot(ctx.cwd)) ?? "";
		if (repoRoot === "") {
			const initialize = await ctx.ui.confirm(
				"Initialize git repository?",
				`${ctx.cwd} is not a git repository.\n\nThe orchestrator needs git for isolated worktrees and exact verification commits. Initialize it here?`,
			);
			if (!initialize) {
				ctx.ui.notify("Orchestration cancelled: no git repository", "info");
				return;
			}
			repoRoot = await initializeRepository(ctx.cwd);
		}
		if (!(await hasCommits(repoRoot))) {
			const create = await ctx.ui.confirm(
				"Create the first commit?",
				"The repository has no commits yet. Worktrees and verification need at least one commit. Create an empty initial commit?",
			);
			if (!create) {
				ctx.ui.notify("Orchestration cancelled: repository has no commits", "info");
				return;
			}
			await createInitialCommit(repoRoot);
		}
	} catch (error) {
		ctx.ui.notify(`Repository setup failed: ${error instanceof Error ? error.message : String(error)}`, "error");
		return;
	}

	ctx.ui.setStatus("orchestrator", "planning");
	let plan: Awaited<ReturnType<typeof generatePlan>>;
	try {
		plan = await generatePlan({
			repoRoot,
			requirement,
			model: ctx.model,
			thinkingLevel: ctx.thinkingLevel,
		});
	} catch (error) {
		ctx.ui.notify(`Planning failed: ${error instanceof Error ? error.message : String(error)}`, "error");
		return;
	}

	const approved = await ctx.ui.confirm(
		"Run this plan?",
		`${plan.tasks.length} tasks:\n${describePlan(plan)}\n\nEach task runs in its own worktree and commits to agent/<task>-<n>.`,
	);
	if (!approved) {
		ctx.ui.notify("Orchestration cancelled", "info");
		return;
	}

	const stateDir = join(repoRoot, ".pi", "orchestrator");
	mkdirSync(stateDir, { recursive: true });
	writeFileSync(join(stateDir, "plan.json"), `${JSON.stringify(plan, null, 2)}\n`);
	const store = OrchestratorStore.open(join(stateDir, "state.jsonl"));
	const artifacts = ArtifactStore.open(join(stateDir, "artifacts"));
	const worktreesDir = join(stateDir, "worktrees");

	ctx.ui.setStatus("orchestrator", "starting workers");
	try {
		await runPlan({
			plan,
			store,
			worker: createSessionWorker({
				repoRoot,
				worktreesDir,
				baseCommit: plan.baseCommit,
				model: ctx.model,
				thinkingLevel: ctx.thinkingLevel,
			}),
			verifier: createRepositoryVerifier({
				repoRoot,
				worktreesDir,
				baseCommit: plan.baseCommit,
				artifacts,
			}),
			onTaskStatus: (taskId, status) => {
				ctx.ui.setStatus("orchestrator", `${taskId}: ${status.kind}`);
			},
		});
	} catch (error) {
		ctx.ui.notify(`Orchestration failed: ${error instanceof Error ? error.message : String(error)}`, "error");
		return;
	}

	const result = summarize(store.snapshot());
	const branchText = result.branches.length > 0 ? ` Branches: ${result.branches.join(", ")}.` : "";
	const message = `Orchestration finished: ${result.done} done, ${result.failed} failed, ${result.waiting} waiting, ${result.cancelled} cancelled.${branchText}`;
	ctx.ui.notify(message, result.failed > 0 || result.waiting > 0 ? "warning" : "info");
}

export default function orchestratorExtension(pi: ExtensionAPI): void {
	pi.registerCommand("orchestrate", {
		description: "Plan a requirement, run its tasks, and verify each result",
		handler: async (args, ctx) => {
			const requirement = args.trim();
			if (requirement === "") {
				ctx.ui.notify("Usage: /orchestrate <requirement>", "info");
				return;
			}
			if (!ctx.hasUI) {
				ctx.ui.notify("Run this command in interactive mode, or use `pi orchestrate`", "error");
				return;
			}
			try {
				await orchestrate(requirement, ctx);
			} finally {
				ctx.ui.setStatus("orchestrator", undefined);
			}
		},
	});
}
