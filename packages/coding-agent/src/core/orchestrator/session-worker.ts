/**
 * A worker runner that starts one Pi session per attempt.
 *
 * The attempt gets its own git worktree, a restricted tool set, and the
 * `submit_report` tool. The session's final report is the only accepted way
 * to end the run.
 */

import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { Model } from "@earendil-works/pi-ai";
import { defineTool } from "../extensions/types.ts";
import { createAgentSession } from "../sdk.ts";
import { createSubmitReportTool, type ReportSink } from "./report-tool.ts";
import type { WorkerAttemptContext, WorkerOutcome, WorkerRunner } from "./scheduler.ts";
import type { CommitSha, Report, TaskSpec } from "./types.ts";
import { createWorkerWorktree, removeWorktree } from "./worktree.ts";

const WORKER_TOOLS = ["read", "write", "edit", "bash", "grep", "find", "ls", "submit_report"];

export interface SessionWorkerOptions {
	repoRoot: string;
	worktreesDir: string;
	baseCommit: CommitSha;
	/** Model for worker sessions. Default: the host's configured default. */
	model?: Model<any>;
	thinkingLevel?: ThinkingLevel;
	/** Keep attempt worktrees for inspection. Default false. */
	keepWorktrees?: boolean;
}

function buildWorkerPrompt(task: TaskSpec, baseCommit: CommitSha): string {
	const lines = [
		"You are a coding worker. Complete exactly one task in the current git worktree.",
		"",
		`Task: ${task.title}`,
		`Task id: ${task.id}`,
		`Base commit: ${baseCommit}`,
		`Write scope: ${task.writeScope.join(", ") || "(read-only task)"}`,
		"",
		"Rules:",
		"- Only modify paths inside the write scope. Do not touch protected paths.",
		"- Run the acceptance commands yourself before reporting ready.",
		"- Commit your work with git on the current branch. Do not push, merge, or rebase.",
		"- If you install dependencies, never commit node_modules; commit the lockfile if it is in scope.",
		"- Do not create pull requests.",
		"",
		"Acceptance commands:",
	];
	if (task.acceptance.commands.length === 0) {
		lines.push("(none)");
	} else {
		for (const check of task.acceptance.commands) lines.push(`- ${check.name}: ${check.command}`);
	}
	lines.push(
		"",
		"When you are done, call submit_report once:",
		'- kind "ready": include the commit sha, a short summary, and at least one evidence id.',
		'- kind "blocked": ask one concrete question.',
		'- kind "failed": explain why the task cannot be completed.',
		"Do not report ready without a commit and without running the acceptance commands.",
	);
	return lines.join("\n");
}

/**
 * Create the production worker runner. Each attempt creates a worktree,
 * runs a session in it, and removes the worktree afterwards unless asked to
 * keep it.
 */
export function createSessionWorker(options: SessionWorkerOptions): WorkerRunner {
	return {
		async run({ task, attemptId, signal, onProgress }: WorkerAttemptContext): Promise<WorkerOutcome> {
			const worktree = await createWorkerWorktree({
				repoRoot: options.repoRoot,
				worktreesDir: options.worktreesDir,
				attemptId,
				branch: `agent/${attemptId}`,
				baseCommit: options.baseCommit,
			});

			let finalReport: Report | undefined;
			const sink: ReportSink = {
				submit({ report }) {
					if (report.kind !== "progress" && finalReport !== undefined) {
						return { kind: "rejected", reason: "a final report was already submitted" };
					}
					if (report.kind !== "progress") finalReport = report;
					return { kind: "accepted" };
				},
			};
			const submitTool = defineTool(createSubmitReportTool({ taskId: task.id, attemptId, sink }));

			const { session } = await createAgentSession({
				cwd: worktree.path,
				tools: WORKER_TOOLS,
				customTools: [submitTool],
				model: options.model,
				thinkingLevel: options.thinkingLevel,
			});

			const abort = () => {
				void session.abort();
			};
			signal.addEventListener("abort", abort, { once: true });
			const unsubscribe = session.subscribe((event) => {
				if (event.type === "tool_execution_start") onProgress?.(event.toolName);
			});

			try {
				await session.prompt(buildWorkerPrompt(task, options.baseCommit));
			} catch (error) {
				const detail = error instanceof Error ? error.message : String(error);
				return { kind: "crashed", detail };
			} finally {
				unsubscribe();
				signal.removeEventListener("abort", abort);
				session.dispose();
				if (!options.keepWorktrees) {
					await removeWorktree(options.repoRoot, worktree.path).catch(() => {});
				}
			}

			if (signal.aborted) return { kind: "no-report" };
			if (finalReport === undefined) return { kind: "no-report" };
			return { kind: "report", report: finalReport };
		},
	};
}
