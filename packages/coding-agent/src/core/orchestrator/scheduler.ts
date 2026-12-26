/**
 * The supervisor loop: dispatch ready tasks, await worker attempts with a
 * deadline, verify reported commits, and record every transition in the
 * checkpoint store.
 *
 * Workers and the verifier are injected, so the loop runs without a model in
 * tests and without git in production wiring.
 */

import { initialStatuses, readyTaskIds, taskById } from "./plan.ts";
import type { OrchestratorStore } from "./store.ts";
import type {
	AttemptId,
	CommitSha,
	FailureReason,
	OrcEntry,
	Plan,
	Report,
	TaskId,
	TaskSpec,
	TaskStatus,
	Verdict,
} from "./types.ts";

/** What a worker runner needs for one attempt. */
export interface WorkerAttemptContext {
	task: TaskSpec;
	attemptId: AttemptId;
	signal: AbortSignal;
	/** Optional progress line for the UI, such as the tool the worker is running. */
	onProgress?: (message: string) => void;
	/** Commits of this task's dependencies, in plan order. */
	dependencyCommits: CommitSha[];
}

/** How a worker run ended. A `report` must be final; progress alone counts as no report. */
export type WorkerOutcome =
	| {
			kind: "report";
			report: Report /** Commit the attempt started from, after dependency merges. */;
			baseCommit?: CommitSha;
	  }
	| { kind: "no-report" }
	| { kind: "crashed"; detail: string };

/** Runs one attempt; production code starts an AgentSession here. */
export interface WorkerRunner {
	run(context: WorkerAttemptContext): Promise<WorkerOutcome>;
}

/** Verifies one attempt at an exact commit. */
export interface VerifierRunner {
	verify(input: {
		task: TaskSpec;
		attemptId: AttemptId;
		commit: CommitSha;
		/** Attempt base, including dependency commits. */
		baseCommit: CommitSha;
		onProgress?: (message: string) => void;
	}): Promise<Verdict>;
}

export interface SchedulerOptions {
	plan: Plan;
	store: OrchestratorStore;
	worker: WorkerRunner;
	verifier: VerifierRunner;
	/** Attempts that may run at once. Default 1. */
	maxWorkers?: number;
	/** Extra attempts after the first failure. Default 0. */
	maxRetries?: number;
	/** Per-attempt deadline. Default: the task budget in minutes. */
	timeoutMs?: (task: TaskSpec) => number;
	/** Receives every committed task status change. */
	onTaskStatus?: (taskId: TaskId, status: TaskStatus) => void;
	/** Receives worker progress lines, such as the current tool. */
	onWorkerProgress?: (taskId: TaskId, message: string) => void;
	/** End attempts a previous process left running. Default true. */
	reconcile?: boolean;
	/** Retry tasks that were left failed by an earlier run. Default false. */
	retryFailed?: boolean;
	/** Retry these tasks even when they wait for a person. */
	retryTasks?: TaskId[];
}

type AttemptResult =
	| { kind: "done" }
	| { kind: "needs-person" }
	| { kind: "cancelled" }
	| { kind: "failed"; retryable: boolean };

function mustAppend(store: OrchestratorStore, entry: OrcEntry): void {
	const result = store.append(entry);
	if (result.kind === "rejected") {
		throw new Error(`orchestrator store rejected ${entry.kind}: ${result.reason}`);
	}
}

type TaskStatusListener = ((taskId: TaskId, status: TaskStatus) => void) | undefined;

function setTaskStatus(
	store: OrchestratorStore,
	onTaskStatus: TaskStatusListener,
	taskId: TaskId,
	status: TaskStatus,
): void {
	mustAppend(store, { kind: "task-status", taskId, status });
	onTaskStatus?.(taskId, status);
}

function countAttempts(store: OrchestratorStore, taskId: TaskId): number {
	return Object.values(store.snapshot().attempts).filter((attempt) => attempt.taskId === taskId).length;
}

function errorDetail(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/**
 * End every attempt a previous process left running and fail the task that
 * owned it. Returns the tasks a fresh scheduler should retry once.
 */
export function reconcileInterrupted(store: OrchestratorStore): TaskId[] {
	const snapshot = store.snapshot();
	const interrupted: TaskId[] = [];
	for (const [attemptId, attempt] of Object.entries(snapshot.attempts)) {
		if (attempt.status.kind === "ended") continue;
		mustAppend(store, {
			kind: "attempt-status",
			attemptId,
			taskId: attempt.taskId,
			status: { kind: "ended", outcome: { kind: "crashed", detail: "host restarted" } },
		});
	}
	for (const [taskId, status] of Object.entries(snapshot.tasks)) {
		if (status.kind !== "running" && status.kind !== "verifying") continue;
		interrupted.push(taskId);
		mustAppend(store, {
			kind: "task-status",
			taskId,
			status: {
				kind: "failed",
				reason: { kind: "environment", detail: "host restarted during the attempt" },
			},
		});
	}
	return interrupted;
}

/** Append the plan and initial task statuses when the store does not have them yet. */
export function ensurePlan(store: OrchestratorStore, plan: Plan): void {
	const snapshot = store.snapshot();
	const storedPlan = snapshot.plans[plan.id];
	if (storedPlan !== undefined && JSON.stringify(storedPlan) !== JSON.stringify(plan)) {
		throw new Error(`state contains plan ${plan.id} with different tasks; open a new state directory for this plan`);
	}
	if (storedPlan === undefined && Object.keys(snapshot.plans).length > 0) {
		throw new Error("state contains a different plan; open a new state directory for this plan");
	}
	if (storedPlan === undefined) {
		mustAppend(store, { kind: "plan", plan });
	}
	const statuses = initialStatuses(plan);
	for (const task of plan.tasks) {
		if (store.snapshot().tasks[task.id] === undefined) {
			mustAppend(store, { kind: "task-status", taskId: task.id, status: statuses[task.id] ?? { kind: "ready" } });
		}
	}
}

async function runAttempt(options: {
	task: TaskSpec;
	attemptId: AttemptId;
	store: OrchestratorStore;
	worker: WorkerRunner;
	verifier: VerifierRunner;
	timeoutMs: number;
	planBaseCommit: CommitSha;
	onTaskStatus: TaskStatusListener;
	onWorkerProgress: ((taskId: TaskId, message: string) => void) | undefined;
}): Promise<AttemptResult> {
	const { task, attemptId, store } = options;

	const current = store.snapshot().tasks[task.id];
	if (current?.kind === "blocked") {
		setTaskStatus(store, options.onTaskStatus, task.id, { kind: "ready" });
	}

	mustAppend(store, { kind: "attempt-status", attemptId, taskId: task.id, status: { kind: "queued" } });
	mustAppend(store, { kind: "attempt-status", attemptId, taskId: task.id, status: { kind: "preparing" } });
	setTaskStatus(store, options.onTaskStatus, task.id, { kind: "running", attemptId });
	mustAppend(store, { kind: "attempt-status", attemptId, taskId: task.id, status: { kind: "running" } });

	const controller = new AbortController();
	let timedOut = false;
	const timer = setTimeout(() => {
		timedOut = true;
		controller.abort();
	}, options.timeoutMs);

	let outcome: WorkerOutcome | { kind: "timed-out" };
	const snapshot = store.snapshot();
	const dependencyCommits = task.dependsOn.flatMap((dep) => {
		const status = snapshot.tasks[dep];
		return status?.kind === "done" ? [status.commit] : [];
	});
	try {
		// Race the abort signal so a runner that ignores it cannot hang the plan.
		const aborted = new Promise<never>((_resolve, reject) => {
			controller.signal.addEventListener("abort", () => reject(new Error("attempt aborted")), { once: true });
		});
		outcome = await Promise.race([
			options.worker.run({
				task,
				attemptId,
				signal: controller.signal,
				dependencyCommits,
				onProgress: (message) => options.onWorkerProgress?.(task.id, message),
			}),
			aborted,
		]);
	} catch (error) {
		outcome = { kind: "crashed", detail: errorDetail(error) };
	} finally {
		clearTimeout(timer);
	}
	if (timedOut) outcome = { kind: "timed-out" };

	if (outcome.kind === "report") {
		const report = outcome.report;
		if (report.kind === "progress") {
			mustAppend(store, {
				kind: "attempt-status",
				attemptId,
				taskId: task.id,
				status: { kind: "ended", outcome: { kind: "no-report" } },
			});
			setTaskStatus(store, options.onTaskStatus, task.id, {
				kind: "failed",
				reason: { kind: "product", detail: "worker ended after a progress report without a final report" },
			});
			return { kind: "failed", retryable: true };
		}

		mustAppend(store, { kind: "report", attemptId, taskId: task.id, report });
		mustAppend(store, { kind: "attempt-status", attemptId, taskId: task.id, status: { kind: "reported" } });
		mustAppend(store, {
			kind: "attempt-status",
			attemptId,
			taskId: task.id,
			status: { kind: "ended", outcome: { kind: "reported" } },
		});

		switch (report.kind) {
			case "ready":
				return await verifyReport(options, report.commit, outcome.baseCommit ?? options.planBaseCommit);
			case "blocked":
				setTaskStatus(store, options.onTaskStatus, task.id, {
					kind: "needs-person",
					question: report.question,
				});
				return { kind: "needs-person" };
			case "failed":
				setTaskStatus(store, options.onTaskStatus, task.id, { kind: "failed", reason: report.reason });
				return { kind: "failed", retryable: report.reason.kind !== "contract" };
			case "dropped":
				setTaskStatus(store, options.onTaskStatus, task.id, { kind: "cancelled", reason: report.reason });
				return { kind: "cancelled" };
		}
	}

	if (outcome.kind === "no-report") {
		mustAppend(store, {
			kind: "attempt-status",
			attemptId,
			taskId: task.id,
			status: { kind: "ended", outcome: { kind: "no-report" } },
		});
		setTaskStatus(store, options.onTaskStatus, task.id, {
			kind: "failed",
			reason: { kind: "product", detail: "worker ended without calling submit_report" },
		});
		return { kind: "failed", retryable: true };
	}

	const failure: FailureReason =
		outcome.kind === "timed-out"
			? { kind: "budget", detail: `attempt timed out after ${options.timeoutMs} ms` }
			: { kind: "environment", detail: outcome.detail };
	mustAppend(store, {
		kind: "attempt-status",
		attemptId,
		taskId: task.id,
		status: {
			kind: "ended",
			outcome: outcome.kind === "timed-out" ? { kind: "timed-out" } : { kind: "crashed", detail: outcome.detail },
		},
	});
	setTaskStatus(store, options.onTaskStatus, task.id, { kind: "failed", reason: failure });
	return { kind: "failed", retryable: true };
}

async function verifyReport(
	options: {
		task: TaskSpec;
		attemptId: AttemptId;
		store: OrchestratorStore;
		verifier: VerifierRunner;
		onTaskStatus: TaskStatusListener;
		onWorkerProgress: ((taskId: TaskId, message: string) => void) | undefined;
	},
	commit: CommitSha,
	baseCommit: CommitSha,
): Promise<AttemptResult> {
	const { task, attemptId, store } = options;
	setTaskStatus(store, options.onTaskStatus, task.id, { kind: "verifying", attemptId });

	let verdict: Verdict;
	try {
		verdict = await options.verifier.verify({
			task,
			attemptId,
			commit,
			baseCommit,
			onProgress: (message) => options.onWorkerProgress?.(task.id, message),
		});
	} catch (error) {
		verdict = {
			kind: "fail",
			evidence: [],
			reason: { kind: "environment", detail: `verifier failed: ${errorDetail(error)}` },
		};
	}

	mustAppend(store, { kind: "verdict", attemptId, taskId: task.id, verdict });
	switch (verdict.kind) {
		case "pass":
			setTaskStatus(store, options.onTaskStatus, task.id, { kind: "done", commit });
			return { kind: "done" };
		case "fail":
			setTaskStatus(store, options.onTaskStatus, task.id, { kind: "failed", reason: verdict.reason });
			return { kind: "failed", retryable: verdict.reason.kind !== "contract" };
		case "inconclusive":
			setTaskStatus(store, options.onTaskStatus, task.id, {
				kind: "needs-person",
				question: { text: `verification was inconclusive; evidence: ${verdict.evidence.join(", ") || "none"}` },
			});
			return { kind: "needs-person" };
	}
}

/**
 * Run a plan until no task can start: every task is done, cancelled, failed
 * without retries left, or waiting for a person.
 */
export async function runPlan(options: SchedulerOptions): Promise<void> {
	const { plan, store } = options;
	const retryOnStart = new Set(options.reconcile === false ? [] : reconcileInterrupted(store));
	if (options.retryFailed === true) {
		for (const [taskId, status] of Object.entries(store.snapshot().tasks)) {
			if (status.kind === "failed") retryOnStart.add(taskId);
		}
	}
	for (const taskId of options.retryTasks ?? []) {
		const status = store.snapshot().tasks[taskId];
		if (status?.kind === "failed" || status?.kind === "needs-person") retryOnStart.add(taskId);
	}
	ensurePlan(store, plan);

	const maxWorkers = Math.max(1, options.maxWorkers ?? 1);
	const maxRetries = Math.max(0, options.maxRetries ?? 0);
	const tasks = taskById(plan);
	const running = new Map<TaskId, Promise<void>>();

	const runTask = async (task: TaskSpec): Promise<void> => {
		let attemptNumber = countAttempts(store, task.id) + 1;
		let retries = 0;
		for (;;) {
			const result = await runAttempt({
				task,
				attemptId: `${task.id}-${attemptNumber}`,
				store,
				worker: options.worker,
				verifier: options.verifier,
				timeoutMs: options.timeoutMs?.(task) ?? task.budget.maxMinutes * 60_000,
				planBaseCommit: plan.baseCommit,
				onTaskStatus: options.onTaskStatus,
				onWorkerProgress: options.onWorkerProgress,
			});
			attemptNumber++;
			if (result.kind !== "failed" || !result.retryable || retries >= maxRetries) return;
			retries++;
		}
	};

	for (;;) {
		const statuses = store.snapshot().tasks;
		const candidates = readyTaskIds(plan, statuses);
		for (const taskId of retryOnStart) {
			const status = statuses[taskId];
			if ((status?.kind === "failed" || status?.kind === "needs-person") && !candidates.includes(taskId)) {
				candidates.push(taskId);
			}
		}
		for (const taskId of candidates) {
			if (running.has(taskId)) continue;
			if (running.size >= maxWorkers) break;
			const task = tasks.get(taskId);
			if (!task) continue;
			retryOnStart.delete(taskId);
			const promise = runTask(task).finally(() => running.delete(taskId));
			running.set(taskId, promise);
		}
		if (running.size === 0) return;
		await Promise.race(running.values());
	}
}
