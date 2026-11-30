/**
 * `/orchestrate <requirement>`: plan a requirement, ask for confirmation,
 * run the tasks in worker sessions, and report the result.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionCommandContext } from "../../core/extensions/types.ts";
import { ArtifactStore } from "../../core/orchestrator/artifacts.ts";
import { formatPlanSummary } from "../../core/orchestrator/plan-format.ts";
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
import { openPlanState } from "../../core/orchestrator/state.ts";
import type { OrchestratorSnapshot } from "../../core/orchestrator/store.ts";
import { sanitizeRefSegment } from "../../core/orchestrator/worktree.ts";

function summarize(
	snapshot: OrchestratorSnapshot,
	planId: string,
): {
	done: number;
	failed: number;
	waiting: number;
	cancelled: number;
	blocked: number;
	branches: string[];
	failures: Array<{ taskId: string; detail: string }>;
} {
	const statuses = Object.values(snapshot.tasks);
	const branches = Object.entries(snapshot.tasks)
		.filter(([, status]) => status.kind === "done")
		.map(([taskId]) => {
			const attempts = Object.entries(snapshot.attempts).filter(([, attempt]) => attempt.taskId === taskId);
			const last = attempts.at(-1);
			return last === undefined ? taskId : `agent/${sanitizeRefSegment(planId)}/${last[0]}`;
		});
	const failures = Object.entries(snapshot.tasks).flatMap(([taskId, status]) =>
		status.kind === "failed" ? [{ taskId, detail: `${status.reason.kind}: ${status.reason.detail}` }] : [],
	);
	return {
		done: statuses.filter((status) => status.kind === "done").length,
		failed: statuses.filter((status) => status.kind === "failed").length,
		waiting: statuses.filter((status) => status.kind === "needs-person").length,
		cancelled: statuses.filter((status) => status.kind === "cancelled").length,
		blocked: statuses.filter((status) => status.kind === "blocked").length,
		branches,
		failures,
	};
}

async function orchestrate(requirement: string, explore: boolean, ctx: ExtensionCommandContext): Promise<void> {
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
	const planStart = Date.now();
	const timer = setInterval(() => {
		ctx.ui.setStatus("orchestrator", `planning: ${Math.round((Date.now() - planStart) / 1000)}s`);
	}, 1000);
	try {
		plan = await generatePlan({
			repoRoot,
			requirement,
			model: ctx.model,
			explore,
			onProgress: (message) =>
				ctx.ui.setStatus("orchestrator", `${message} (${Math.round((Date.now() - planStart) / 1000)}s)`),
		});
	} catch (error) {
		ctx.ui.notify(`Planning failed: ${error instanceof Error ? error.message : String(error)}`, "error");
		return;
	} finally {
		clearInterval(timer);
	}

	const stateDir = join(repoRoot, ".pi", "orchestrator");
	mkdirSync(stateDir, { recursive: true });
	const planPath = join(stateDir, "plan.json");
	writeFileSync(planPath, `${JSON.stringify(plan, null, 2)}\n`);

	const approved = await ctx.ui.confirm(
		`Run plan with ${plan.tasks.length} tasks?`,
		`${formatPlanSummary(plan)}\n\nFull plan: ${planPath}\nEach task runs in its own worktree and commits to agent/<task>-<n>.`,
	);
	if (!approved) {
		ctx.ui.notify(`Orchestration cancelled; plan saved to ${planPath}`, "info");
		return;
	}

	const planState = openPlanState(stateDir, plan);
	if (planState.archivedPath !== undefined) {
		ctx.ui.notify(`Previous plan state archived to ${planState.archivedPath}`, "info");
	}
	const artifacts = ArtifactStore.open(join(stateDir, "artifacts"));
	const worktreesDir = join(stateDir, "worktrees");

	ctx.ui.setStatus("orchestrator", "starting workers");
	let activeTaskId: string | undefined;
	let activeSince = Date.now();
	let lastAction = "starting";
	const updateActiveStatus = () => {
		if (activeTaskId === undefined) return;
		const elapsed = Math.round((Date.now() - activeSince) / 1000);
		ctx.ui.setStatus("orchestrator", `${activeTaskId}: ${lastAction} (${elapsed}s)`);
	};
	const taskTimer = setInterval(updateActiveStatus, 1000);
	try {
		await runPlan({
			plan,
			store: planState.store,
			worker: createSessionWorker({
				repoRoot,
				worktreesDir,
				planId: plan.id,
				baseCommit: plan.baseCommit,
				model: ctx.model,
				thinkingLevel: ctx.thinkingLevel,
			}),
			verifier: createRepositoryVerifier({
				repoRoot,
				worktreesDir,
				planId: plan.id,
				baseCommit: plan.baseCommit,
				artifacts,
			}),
			onTaskStatus: (taskId, status) => {
				if (status.kind === "running" || status.kind === "verifying") {
					if (activeTaskId !== taskId) {
						activeTaskId = taskId;
						activeSince = Date.now();
						lastAction = status.kind;
					} else if (status.kind === "verifying") {
						lastAction = "verifying";
					}
					updateActiveStatus();
					return;
				}
				if (activeTaskId === taskId) activeTaskId = undefined;
				ctx.ui.setStatus("orchestrator", `${taskId}: ${status.kind}`);
			},
			onWorkerProgress: (taskId, message) => {
				if (activeTaskId !== taskId) return;
				lastAction = message;
				updateActiveStatus();
			},
		});
	} catch (error) {
		ctx.ui.notify(`Orchestration failed: ${error instanceof Error ? error.message : String(error)}`, "error");
		return;
	} finally {
		clearInterval(taskTimer);
	}

	const result = summarize(planState.store.snapshot(), plan.id);
	const branchText = result.branches.length > 0 ? ` Branches: ${result.branches.join(", ")}.` : "";
	const failureText = result.failures
		.slice(0, 3)
		.map((failure) => `\n- ${failure.taskId}: ${failure.detail}`)
		.join("");
	const blockedText = result.blocked > 0 ? `, ${result.blocked} blocked` : "";
	const message = `Orchestration finished: ${result.done} done, ${result.failed} failed${blockedText}, ${result.waiting} waiting, ${result.cancelled} cancelled.${failureText}${branchText}`;
	ctx.ui.notify(message, result.failed > 0 || result.waiting > 0 ? "warning" : "info");
	if (result.failed > 0) ctx.ui.notify(`Details: ${stateDir}`, "info");
}

export default function orchestratorExtension(pi: ExtensionAPI): void {
	pi.registerCommand("orchestrate", {
		description: "Plan a requirement, run its tasks, and verify each result",
		handler: async (args, ctx) => {
			const raw = args.trim();
			const explore = raw === "--explore" || raw.startsWith("--explore ");
			const requirement = explore ? raw.slice("--explore".length).trim() : raw;
			if (requirement === "") {
				ctx.ui.notify("Usage: /orchestrate [--explore] <requirement>", "info");
				return;
			}
			if (!ctx.hasUI) {
				ctx.ui.notify("Run this command in interactive mode, or use `pi orchestrate`", "error");
				return;
			}
			try {
				await orchestrate(requirement, explore, ctx);
			} finally {
				ctx.ui.setStatus("orchestrator", undefined);
			}
		},
	});
}
