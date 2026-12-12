/**
 * Runnable demo of the M1 orchestrator pieces: plan validation, checkpoint
 * store, replay after restart, and rejected transitions.
 *
 * Run from packages/coding-agent:
 *   node --import ./src/experimental/source-resolver.ts test/orchestrator/demo.ts
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initialStatuses, validatePlan } from "../../src/core/orchestrator/plan.ts";
import { OrchestratorStore } from "../../src/core/orchestrator/store.ts";
import type { OrcEntry, Plan, TaskSpec } from "../../src/core/orchestrator/types.ts";

function makeTask(overrides: Partial<TaskSpec>): TaskSpec {
	return {
		id: "t1",
		kind: "implement",
		title: "task",
		dependsOn: [],
		writeScope: ["src"],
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

const plan: Plan = {
	id: "demo-plan",
	requirement: "add a users API, a web page for it, and tests",
	baseCommit: "abc123",
	policyVersion: 1,
	tasks: [
		makeTask({ id: "api", title: "users API", writeScope: ["src/api"] }),
		makeTask({ id: "web", title: "web page", dependsOn: ["api"], writeScope: ["src/web"] }),
		makeTask({ id: "tests", title: "tests", dependsOn: ["web"], writeScope: ["test"] }),
	],
};

function describeEntry(entry: OrcEntry): string {
	switch (entry.kind) {
		case "plan":
			return `plan ${entry.plan.id}`;
		case "task-status":
			return `task ${entry.taskId} -> ${entry.status.kind}`;
		case "attempt-status":
			return `attempt ${entry.attemptId} -> ${entry.status.kind}`;
		case "report":
			return `report ${entry.attemptId} -> ${entry.report.kind}`;
		case "verdict":
			return `verdict ${entry.attemptId} -> ${entry.verdict.kind}`;
	}
}

const dir = mkdtempSync(join(tmpdir(), "orc-demo-"));
const storePath = join(dir, "orc.jsonl");

try {
	// 1. A broken plan is rejected with a reason per problem.
	const broken = {
		...plan,
		tasks: [
			...plan.tasks,
			makeTask({ id: "api2", title: "conflicts with api", writeScope: ["src/api/users.ts"] }),
			makeTask({ id: "loop-a", title: "a", dependsOn: ["loop-b"], writeScope: ["src/la"] }),
			makeTask({ id: "loop-b", title: "b", dependsOn: ["loop-a"], writeScope: ["src/lb"] }),
		],
	};
	console.log("== validatePlan (broken plan) ==");
	for (const issue of validatePlan(broken)) {
		console.log(`  [${issue.kind}] ${issue.message}`);
	}

	// 2. The valid plan passes.
	console.log("\n== validatePlan (valid plan) ==");
	console.log(`  issues: ${validatePlan(plan).length}`);

	// 3. Initial statuses: api ready, the rest blocked on their dependencies.
	console.log("\n== initial statuses ==");
	for (const [id, status] of Object.entries(initialStatuses(plan))) {
		console.log(`  ${id}: ${JSON.stringify(status)}`);
	}

	// 4. Checkpoint flow: plan + statuses into the store.
	const store = OrchestratorStore.open(storePath);
	const initialEntries: OrcEntry[] = [
		{ kind: "plan", plan },
		{ kind: "task-status", taskId: "api", status: { kind: "ready" } },
		{ kind: "task-status", taskId: "web", status: { kind: "blocked", on: ["api"] } },
		{ kind: "task-status", taskId: "tests", status: { kind: "blocked", on: ["web"] } },
	];
	for (const entry of initialEntries) {
		const result = store.append(entry);
		if (result.kind === "rejected") throw new Error(`unexpected rejection: ${result.reason}`);
	}

	// 5. An illegal transition is rejected and changes nothing.
	console.log("\n== rejected transition ==");
	const rejected = store.append({ kind: "task-status", taskId: "web", status: { kind: "ready" } });
	if (rejected.kind !== "rejected") throw new Error("web should not be ready yet");
	console.log(`  web -> ready: ${rejected.reason}`);
	console.log(`  web status unchanged: ${JSON.stringify(store.snapshot().tasks.web)}`);

	// 6. Happy path for api: dispatch, work, report, verify, pass, done.
	console.log("\n== attempt lifecycle (api) ==");
	const steps: OrcEntry[] = [
		{ kind: "attempt-status", attemptId: "api-1", taskId: "api", status: { kind: "queued" } },
		{ kind: "attempt-status", attemptId: "api-1", taskId: "api", status: { kind: "preparing" } },
		{ kind: "task-status", taskId: "api", status: { kind: "running", attemptId: "api-1" } },
		{ kind: "attempt-status", attemptId: "api-1", taskId: "api", status: { kind: "running" } },
		{ kind: "report", attemptId: "api-1", taskId: "api", report: { kind: "progress", note: "writing handler" } },
		{
			kind: "report",
			attemptId: "api-1",
			taskId: "api",
			report: { kind: "ready", summary: "users API done", commit: "deadbeef", evidence: ["cmd-1"], artifacts: [] },
		},
		{ kind: "attempt-status", attemptId: "api-1", taskId: "api", status: { kind: "reported" } },
		{
			kind: "attempt-status",
			attemptId: "api-1",
			taskId: "api",
			status: { kind: "ended", outcome: { kind: "reported" } },
		},
		{ kind: "task-status", taskId: "api", status: { kind: "verifying", attemptId: "api-1" } },
		{ kind: "verdict", attemptId: "api-1", taskId: "api", verdict: { kind: "pass", evidence: ["cmd-1"] } },
		{ kind: "task-status", taskId: "api", status: { kind: "done", commit: "deadbeef" } },
	];
	for (const entry of steps) {
		const result = store.append(entry);
		if (result.kind === "rejected") throw new Error(`unexpected rejection: ${result.reason}`);
		console.log(`  ${describeEntry(entry)}`);
	}

	// 7. With api done, web becomes ready.
	const webReady = store.append({ kind: "task-status", taskId: "web", status: { kind: "ready" } });
	if (webReady.kind !== "appended") throw new Error("web should become ready after api is done");
	console.log("\n== dependency unlock ==");
	console.log(`  web -> ready (api is done)`);

	// 8. Restart: reopen the store and replay.
	const reopened = OrchestratorStore.open(storePath);
	console.log("\n== replay after restart ==");
	console.log(`  entries on disk: ${reopened.entryCount}`);
	console.log(`  snapshot equal: ${JSON.stringify(reopened.snapshot()) === JSON.stringify(store.snapshot())}`);
	console.log(`  final statuses:`);
	for (const [id, status] of Object.entries(reopened.snapshot().tasks)) {
		console.log(`    ${id}: ${JSON.stringify(status)}`);
	}
} finally {
	rmSync(dir, { recursive: true, force: true });
}
