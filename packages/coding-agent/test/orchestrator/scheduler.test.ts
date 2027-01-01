import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runPlan, type VerifierRunner, type WorkerRunner } from "../../src/core/orchestrator/scheduler.ts";
import { OrchestratorStore } from "../../src/core/orchestrator/store.ts";
import type { Plan, Report, TaskSpec, Verdict } from "../../src/core/orchestrator/types.ts";

const dirs: string[] = [];

function tempStore(): OrchestratorStore {
	const dir = mkdtempSync(join(tmpdir(), "orc-scheduler-"));
	dirs.push(dir);
	return OrchestratorStore.open(join(dir, "orc.jsonl"));
}

afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function makeTask(id: string, overrides: Partial<TaskSpec> = {}): TaskSpec {
	return {
		id,
		kind: "implement",
		title: id,
		dependsOn: [],
		writeScope: [`src/${id}`],
		acceptance: {
			commands: [{ name: "check", command: "true", timeoutMs: 1000 }],
			contracts: [],
			protectedPaths: [],
			flakyReruns: 0,
		},
		budget: { maxMinutes: 10, maxTurns: 20, maxCostUsd: 1 },
		...overrides,
	};
}

function makePlan(tasks: TaskSpec[]): Plan {
	return {
		id: "plan-1",
		requirement: "test",
		baseCommit: "base",
		policyVersion: 1,
		tasks,
	};
}

function readyReport(task: TaskSpec): Report {
	return {
		kind: "ready",
		summary: `${task.id} done`,
		commit: `commit-${task.id}`,
		evidence: [`evidence-${task.id}`],
		artifacts: [],
	};
}

const passVerdict: Verdict = { kind: "pass", evidence: ["evidence"] };
const failVerdict: Verdict = {
	kind: "fail",
	evidence: ["evidence"],
	reason: { kind: "product", detail: "check failed" },
};

function reportingWorker(report: Report, calls: TaskSpec[] = []): WorkerRunner {
	return {
		async run(context) {
			calls.push(context.task);
			return { kind: "report", report };
		},
	};
}

const passingVerifier: VerifierRunner = { verify: async () => passVerdict };

describe("runPlan", () => {
	it("runs a task from ready to done with verification", async () => {
		const store = tempStore();
		const plan = makePlan([makeTask("t1")]);
		const calls: TaskSpec[] = [];
		await runPlan({
			plan,
			store,
			worker: reportingWorker(readyReport(plan.tasks[0] as TaskSpec), calls),
			verifier: passingVerifier,
		});

		const snapshot = store.snapshot();
		expect(snapshot.tasks.t1).toEqual({ kind: "done", commit: "commit-t1" });
		expect(snapshot.attempts["t1-1"]?.status.kind).toBe("ended");
		expect(snapshot.verdicts["t1-1"]?.kind).toBe("pass");
		expect(calls).toHaveLength(1);
	});

	it("waits for dependencies before dispatching", async () => {
		const store = tempStore();
		const plan = makePlan([makeTask("t1"), makeTask("t2", { dependsOn: ["t1"] })]);
		const order: string[] = [];
		const worker: WorkerRunner = {
			async run(context) {
				order.push(context.task.id);
				await new Promise((resolve) => setTimeout(resolve, 5));
				return { kind: "report", report: readyReport(context.task) };
			},
		};
		await runPlan({ plan, store, worker, verifier: passingVerifier, maxWorkers: 2 });
		expect(order).toEqual(["t1", "t2"]);
		expect(store.snapshot().tasks.t2?.kind).toBe("done");
	});

	it("runs independent tasks concurrently", async () => {
		const store = tempStore();
		const plan = makePlan([makeTask("t1"), makeTask("t2")]);
		let active = 0;
		let maxActive = 0;
		const worker: WorkerRunner = {
			async run(context) {
				active++;
				maxActive = Math.max(maxActive, active);
				await new Promise((resolve) => setTimeout(resolve, 20));
				active--;
				return { kind: "report", report: readyReport(context.task) };
			},
		};
		await runPlan({ plan, store, worker, verifier: passingVerifier, maxWorkers: 2 });
		expect(maxActive).toBe(2);
	});

	it("retries a failed verification up to maxRetries", async () => {
		const store = tempStore();
		const plan = makePlan([makeTask("t1")]);
		const calls: TaskSpec[] = [];
		const failingVerifier: VerifierRunner = { verify: async () => failVerdict };
		await runPlan({
			plan,
			store,
			worker: reportingWorker(readyReport(plan.tasks[0] as TaskSpec), calls),
			verifier: failingVerifier,
			maxRetries: 1,
		});
		expect(calls).toHaveLength(2);
		expect(store.snapshot().tasks.t1?.kind).toBe("failed");
		expect(Object.keys(store.snapshot().attempts).sort()).toEqual(["t1-1", "t1-2"]);
	});

	it("fails an attempt that times out", async () => {
		const store = tempStore();
		const plan = makePlan([makeTask("t1")]);
		const worker: WorkerRunner = { run: () => new Promise(() => {}) };
		await runPlan({ plan, store, worker, verifier: passingVerifier, timeoutMs: () => 20 });
		const status = store.snapshot().tasks.t1;
		expect(status?.kind).toBe("failed");
		expect(status?.kind === "failed" ? status.reason.kind : "").toBe("budget");
		expect(store.snapshot().attempts["t1-1"]?.status.kind).toBe("ended");
	});

	it("fails an attempt that ends without a report", async () => {
		const store = tempStore();
		const plan = makePlan([makeTask("t1")]);
		await runPlan({ plan, store, worker: { run: async () => ({ kind: "no-report" }) }, verifier: passingVerifier });
		expect(store.snapshot().tasks.t1?.kind).toBe("failed");
	});

	it("stops at a blocked report and records the question", async () => {
		const store = tempStore();
		const plan = makePlan([makeTask("t1")]);
		await runPlan({
			plan,
			store,
			worker: reportingWorker({ kind: "blocked", question: { text: "pick a version" } }),
			verifier: passingVerifier,
		});
		const status = store.snapshot().tasks.t1;
		expect(status).toEqual({ kind: "needs-person", question: { text: "pick a version" } });
	});

	it("fails the task when the worker throws", async () => {
		const store = tempStore();
		const plan = makePlan([makeTask("t1")]);
		await runPlan({
			plan,
			store,
			worker: {
				run: async () => {
					throw new Error("boom");
				},
			},
			verifier: passingVerifier,
		});
		const status = store.snapshot().tasks.t1;
		expect(status?.kind).toBe("failed");
		expect(status?.kind === "failed" ? status.reason.detail : "").toContain("boom");
	});

	it("reports task status changes", async () => {
		const store = tempStore();
		const plan = makePlan([makeTask("t1")]);
		const seen: string[] = [];
		await runPlan({
			plan,
			store,
			worker: reportingWorker(readyReport(plan.tasks[0] as TaskSpec)),
			verifier: passingVerifier,
			onTaskStatus: (taskId, status) => {
				if (taskId === "t1") seen.push(status.kind);
			},
		});
		expect(seen).toEqual(["running", "verifying", "done"]);
	});

	it("forwards worker progress", async () => {
		const store = tempStore();
		const plan = makePlan([makeTask("t1")]);
		const seen: string[] = [];
		const worker: WorkerRunner = {
			async run(context) {
				context.onProgress?.("read");
				return { kind: "report", report: readyReport(context.task) };
			},
		};
		await runPlan({
			plan,
			store,
			worker,
			verifier: passingVerifier,
			onWorkerProgress: (_taskId, message) => seen.push(message),
		});
		expect(seen).toEqual(["read"]);
	});

	it("forwards verifier progress", async () => {
		const store = tempStore();
		const plan = makePlan([makeTask("t1")]);
		const seen: string[] = [];
		const verifier: VerifierRunner = {
			async verify({ onProgress }) {
				onProgress?.("installing dependencies");
				return passVerdict;
			},
		};
		await runPlan({
			plan,
			store,
			worker: reportingWorker(readyReport(plan.tasks[0] as TaskSpec)),
			verifier,
			onWorkerProgress: (_taskId, message) => seen.push(message),
		});
		expect(seen).toContain("installing dependencies");
	});

	it("starts dependent tasks from dependency commits", async () => {
		const store = tempStore();
		const plan = makePlan([makeTask("t1"), makeTask("t2", { dependsOn: ["t1"] })]);
		const seenDependencies: string[][] = [];
		const seenBases: string[] = [];
		const worker: WorkerRunner = {
			async run(context) {
				seenDependencies.push([...context.dependencyCommits]);
				return {
					kind: "report",
					report: readyReport(context.task),
					baseCommit: context.dependencyCommits[0] ?? "base",
				};
			},
		};
		const verifier: VerifierRunner = {
			async verify(input) {
				seenBases.push(input.baseCommit);
				return passVerdict;
			},
		};

		await runPlan({ plan, store, worker, verifier, maxWorkers: 1 });
		expect(seenDependencies[0]).toEqual([]);
		expect(seenDependencies[1]).toEqual(["commit-t1"]);
		expect(seenBases[1]).toBe("commit-t1");
	});

	it("retries failed tasks when retryFailed is set", async () => {
		const store = tempStore();
		const plan = makePlan([makeTask("t1")]);
		const append = (entry: Parameters<OrchestratorStore["append"]>[0]) => {
			const result = store.append(entry);
			if (result.kind === "rejected") throw new Error(result.reason);
		};
		append({ kind: "plan", plan });
		append({ kind: "task-status", taskId: "t1", status: { kind: "ready" } });
		append({ kind: "attempt-status", attemptId: "t1-1", taskId: "t1", status: { kind: "queued" } });
		append({ kind: "task-status", taskId: "t1", status: { kind: "running", attemptId: "t1-1" } });
		append({
			kind: "attempt-status",
			attemptId: "t1-1",
			taskId: "t1",
			status: { kind: "ended", outcome: { kind: "crashed", detail: "old" } },
		});
		append({
			kind: "task-status",
			taskId: "t1",
			status: { kind: "failed", reason: { kind: "product", detail: "old failure" } },
		});

		await runPlan({
			plan,
			store,
			worker: reportingWorker(readyReport(plan.tasks[0] as TaskSpec)),
			verifier: passingVerifier,
			retryFailed: true,
		});
		expect(store.snapshot().tasks.t1).toEqual({ kind: "done", commit: "commit-t1" });
	});

	it("retries a task that waits for a person", async () => {
		const store = tempStore();
		const plan = makePlan([makeTask("t1")]);
		const append = (entry: Parameters<OrchestratorStore["append"]>[0]) => {
			const result = store.append(entry);
			if (result.kind === "rejected") throw new Error(result.reason);
		};
		append({ kind: "plan", plan });
		append({ kind: "task-status", taskId: "t1", status: { kind: "ready" } });
		append({ kind: "attempt-status", attemptId: "t1-1", taskId: "t1", status: { kind: "queued" } });
		append({ kind: "task-status", taskId: "t1", status: { kind: "running", attemptId: "t1-1" } });
		append({
			kind: "attempt-status",
			attemptId: "t1-1",
			taskId: "t1",
			status: { kind: "ended", outcome: { kind: "crashed", detail: "old" } },
		});
		append({ kind: "task-status", taskId: "t1", status: { kind: "needs-person", question: { text: "retry?" } } });

		await runPlan({
			plan,
			store,
			worker: reportingWorker(readyReport(plan.tasks[0] as TaskSpec)),
			verifier: passingVerifier,
			retryTasks: ["t1"],
		});
		expect(store.snapshot().tasks.t1).toEqual({ kind: "done", commit: "commit-t1" });
	});

	it("retries an attempt a previous process left running", async () => {
		const store = tempStore();
		const plan = makePlan([makeTask("t1")]);
		const task = plan.tasks[0] as TaskSpec;
		const append = (entry: Parameters<OrchestratorStore["append"]>[0]) => {
			const result = store.append(entry);
			if (result.kind === "rejected") throw new Error(result.reason);
		};
		append({ kind: "plan", plan });
		append({ kind: "task-status", taskId: "t1", status: { kind: "ready" } });
		append({ kind: "attempt-status", attemptId: "t1-1", taskId: "t1", status: { kind: "queued" } });
		append({ kind: "task-status", taskId: "t1", status: { kind: "running", attemptId: "t1-1" } });

		await runPlan({ plan, store, worker: reportingWorker(readyReport(task)), verifier: passingVerifier });

		const snapshot = store.snapshot();
		expect(snapshot.attempts["t1-1"]?.status).toEqual({
			kind: "ended",
			outcome: { kind: "crashed", detail: "host restarted" },
		});
		expect(snapshot.attempts["t1-2"]?.status.kind).toBe("ended");
		expect(snapshot.tasks.t1).toEqual({ kind: "done", commit: "commit-t1" });
	});
});
