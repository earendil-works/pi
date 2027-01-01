import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { OrchestratorStore } from "../../src/core/orchestrator/store.ts";
import type { OrcEntry, Plan } from "../../src/core/orchestrator/types.ts";

const dirs: string[] = [];

function tempStorePath(): string {
	const dir = mkdtempSync(join(tmpdir(), "orc-store-"));
	dirs.push(dir);
	return join(dir, "orc.jsonl");
}

afterEach(() => {
	for (const dir of dirs.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

function makePlan(): Plan {
	return {
		id: "plan-1",
		requirement: "test requirement",
		baseCommit: "abc123",
		policyVersion: 1,
		tasks: [
			{
				id: "t1",
				kind: "implement",
				title: "task one",
				dependsOn: [],
				writeScope: ["src/a"],
				acceptance: {
					commands: [{ name: "check", command: "true", timeoutMs: 1000 }],
					contracts: [],
					protectedPaths: [],
					flakyReruns: 0,
				},
				budget: { maxMinutes: 10, maxTurns: 20, maxCostUsd: 1 },
			},
			{
				id: "t2",
				kind: "implement",
				title: "task two",
				dependsOn: ["t1"],
				writeScope: ["src/b"],
				acceptance: {
					commands: [{ name: "check", command: "true", timeoutMs: 1000 }],
					contracts: [],
					protectedPaths: [],
					flakyReruns: 0,
				},
				budget: { maxMinutes: 10, maxTurns: 20, maxCostUsd: 1 },
			},
		],
	};
}

function appendAll(store: OrchestratorStore, entries: OrcEntry[]): void {
	for (const entry of entries) {
		const result = store.append(entry);
		expect(result.kind).toBe("appended");
	}
}

/** The entry sequence of one full happy-path attempt for task t1. */
function happyPath(attemptId: string): OrcEntry[] {
	return [
		{ kind: "plan", plan: makePlan() },
		{ kind: "task-status", taskId: "t1", status: { kind: "ready" } },
		{ kind: "task-status", taskId: "t2", status: { kind: "blocked", on: ["t1"] } },
		{ kind: "attempt-status", attemptId, taskId: "t1", status: { kind: "queued" } },
		{ kind: "attempt-status", attemptId, taskId: "t1", status: { kind: "preparing" } },
		{ kind: "attempt-status", attemptId, taskId: "t1", status: { kind: "running" } },
		{ kind: "report", attemptId, taskId: "t1", report: { kind: "progress", note: "working" } },
		{
			kind: "report",
			attemptId,
			taskId: "t1",
			report: { kind: "ready", summary: "done", commit: "deadbeef", evidence: ["e1"], artifacts: [] },
		},
		{ kind: "attempt-status", attemptId, taskId: "t1", status: { kind: "reported" } },
		{ kind: "attempt-status", attemptId, taskId: "t1", status: { kind: "ended", outcome: { kind: "reported" } } },
		{ kind: "task-status", taskId: "t1", status: { kind: "verifying", attemptId } },
		{ kind: "verdict", attemptId, taskId: "t1", verdict: { kind: "pass", evidence: ["e1"] } },
		{ kind: "task-status", taskId: "t1", status: { kind: "done", commit: "deadbeef" } },
	];
}

describe("OrchestratorStore append and replay", () => {
	it("appends entries and rebuilds the snapshot from disk", () => {
		const path = tempStorePath();
		const store = OrchestratorStore.open(path);
		appendAll(store, happyPath("a1"));

		const snapshot = store.snapshot();
		expect(snapshot.tasks.t1).toEqual({ kind: "done", commit: "deadbeef" });
		expect(snapshot.finalReports.a1?.kind).toBe("ready");
		expect(snapshot.verdicts.a1?.kind).toBe("pass");
		expect(store.entryCount).toBe(13);

		const reopened = OrchestratorStore.open(path);
		expect(reopened.entryCount).toBe(13);
		expect(reopened.snapshot()).toEqual(snapshot);
	});

	it("does not write or apply rejected entries", () => {
		const path = tempStorePath();
		const store = OrchestratorStore.open(path);
		appendAll(store, happyPath("a1"));

		const before = store.snapshot();
		const result = store.append({ kind: "task-status", taskId: "t1", status: { kind: "running", attemptId: "a2" } });
		expect(result.kind).toBe("rejected");
		expect(store.snapshot()).toEqual(before);

		const reopened = OrchestratorStore.open(path);
		expect(reopened.entryCount).toBe(13);
	});
});

describe("OrchestratorStore task rules", () => {
	it("rejects unknown tasks", () => {
		const store = OrchestratorStore.open(tempStorePath());
		const result = store.append({ kind: "task-status", taskId: "nope", status: { kind: "ready" } });
		expect(result).toEqual({ kind: "rejected", reason: "unknown task nope" });
	});

	it("rejects ready from blocked while a dependency is pending", () => {
		const store = OrchestratorStore.open(tempStorePath());
		appendAll(store, [
			{ kind: "plan", plan: makePlan() },
			{ kind: "task-status", taskId: "t2", status: { kind: "blocked", on: ["t1"] } },
		]);
		const result = store.append({ kind: "task-status", taskId: "t2", status: { kind: "ready" } });
		expect(result.kind).toBe("rejected");
		expect(result.kind === "rejected" ? result.reason : "").toContain("still waits on t1");
	});

	it("accepts ready from blocked once dependencies are done", () => {
		const store = OrchestratorStore.open(tempStorePath());
		appendAll(store, happyPath("a1"));
		expect(store.append({ kind: "task-status", taskId: "t2", status: { kind: "ready" } }).kind).toBe("appended");
	});

	it("rejects running with an unknown or foreign attempt", () => {
		const store = OrchestratorStore.open(tempStorePath());
		appendAll(store, [
			{ kind: "plan", plan: makePlan() },
			{ kind: "task-status", taskId: "t1", status: { kind: "ready" } },
		]);
		expect(
			store.append({ kind: "task-status", taskId: "t1", status: { kind: "running", attemptId: "a1" } }).kind,
		).toBe("rejected");
	});

	it("rejects done without a pass verdict", () => {
		const store = OrchestratorStore.open(tempStorePath());
		appendAll(store, [
			{ kind: "plan", plan: makePlan() },
			{ kind: "task-status", taskId: "t1", status: { kind: "ready" } },
			{ kind: "attempt-status", attemptId: "a1", taskId: "t1", status: { kind: "queued" } },
			{ kind: "attempt-status", attemptId: "a1", taskId: "t1", status: { kind: "running" } },
			{
				kind: "report",
				attemptId: "a1",
				taskId: "t1",
				report: { kind: "ready", summary: "done", commit: "deadbeef", evidence: ["e1"], artifacts: [] },
			},
			{ kind: "attempt-status", attemptId: "a1", taskId: "t1", status: { kind: "reported" } },
			{ kind: "task-status", taskId: "t1", status: { kind: "verifying", attemptId: "a1" } },
		]);
		const result = store.append({ kind: "task-status", taskId: "t1", status: { kind: "done", commit: "deadbeef" } });
		expect(result.kind).toBe("rejected");
	});

	it("allows retry after a failed verdict", () => {
		const store = OrchestratorStore.open(tempStorePath());
		appendAll(store, [
			{ kind: "plan", plan: makePlan() },
			{ kind: "task-status", taskId: "t1", status: { kind: "ready" } },
			{ kind: "attempt-status", attemptId: "a1", taskId: "t1", status: { kind: "queued" } },
			{ kind: "attempt-status", attemptId: "a1", taskId: "t1", status: { kind: "running" } },
			{
				kind: "report",
				attemptId: "a1",
				taskId: "t1",
				report: {
					kind: "ready",
					summary: "done",
					commit: "deadbeef",
					evidence: ["e1"],
					artifacts: [],
				},
			},
			{ kind: "attempt-status", attemptId: "a1", taskId: "t1", status: { kind: "reported" } },
			{ kind: "task-status", taskId: "t1", status: { kind: "verifying", attemptId: "a1" } },
			{
				kind: "verdict",
				attemptId: "a1",
				taskId: "t1",
				verdict: { kind: "fail", evidence: ["e1"], reason: { kind: "product", detail: "bad" } },
			},
			{
				kind: "attempt-status",
				attemptId: "a1",
				taskId: "t1",
				status: { kind: "ended", outcome: { kind: "reported" } },
			},
			{ kind: "attempt-status", attemptId: "a2", taskId: "t1", status: { kind: "queued" } },
		]);
		const result = store.append({
			kind: "task-status",
			taskId: "t1",
			status: { kind: "running", attemptId: "a2" },
		});
		expect(result.kind).toBe("appended");
	});
});

describe("OrchestratorStore attempt and report rules", () => {
	it("allows one live attempt per task", () => {
		const store = OrchestratorStore.open(tempStorePath());
		appendAll(store, [
			{ kind: "plan", plan: makePlan() },
			{ kind: "task-status", taskId: "t1", status: { kind: "ready" } },
			{ kind: "attempt-status", attemptId: "a1", taskId: "t1", status: { kind: "queued" } },
		]);
		const result = store.append({
			kind: "attempt-status",
			attemptId: "a2",
			taskId: "t1",
			status: { kind: "queued" },
		});
		expect(result).toEqual({ kind: "rejected", reason: "task t1 already has a live attempt" });
	});

	it("rejects a second final report for one attempt", () => {
		const store = OrchestratorStore.open(tempStorePath());
		appendAll(store, [
			{ kind: "plan", plan: makePlan() },
			{ kind: "task-status", taskId: "t1", status: { kind: "ready" } },
			{ kind: "attempt-status", attemptId: "a1", taskId: "t1", status: { kind: "queued" } },
			{
				kind: "report",
				attemptId: "a1",
				taskId: "t1",
				report: { kind: "ready", summary: "done", commit: "deadbeef", evidence: ["e1"], artifacts: [] },
			},
		]);
		const result = store.append({
			kind: "report",
			attemptId: "a1",
			taskId: "t1",
			report: { kind: "dropped", reason: "nothing to do" },
		});
		expect(result.kind).toBe("rejected");
	});

	it("rejects a ready report without evidence", () => {
		const store = OrchestratorStore.open(tempStorePath());
		appendAll(store, [
			{ kind: "plan", plan: makePlan() },
			{ kind: "task-status", taskId: "t1", status: { kind: "ready" } },
			{ kind: "attempt-status", attemptId: "a1", taskId: "t1", status: { kind: "queued" } },
		]);
		const result = store.append({
			kind: "report",
			attemptId: "a1",
			taskId: "t1",
			report: { kind: "ready", summary: "done", commit: "deadbeef", evidence: [], artifacts: [] },
		});
		expect(result).toEqual({ kind: "rejected", reason: "ready requires at least one evidence id" });
	});

	it("rejects ending an attempt as reported without a final report", () => {
		const store = OrchestratorStore.open(tempStorePath());
		appendAll(store, [
			{ kind: "plan", plan: makePlan() },
			{ kind: "task-status", taskId: "t1", status: { kind: "ready" } },
			{ kind: "attempt-status", attemptId: "a1", taskId: "t1", status: { kind: "queued" } },
		]);
		const result = store.append({
			kind: "attempt-status",
			attemptId: "a1",
			taskId: "t1",
			status: { kind: "ended", outcome: { kind: "reported" } },
		});
		expect(result.kind).toBe("rejected");
	});

	it("rejects invalid attempt transitions", () => {
		const store = OrchestratorStore.open(tempStorePath());
		appendAll(store, [
			{ kind: "plan", plan: makePlan() },
			{ kind: "task-status", taskId: "t1", status: { kind: "ready" } },
			{ kind: "attempt-status", attemptId: "a1", taskId: "t1", status: { kind: "queued" } },
		]);
		const result = store.append({
			kind: "attempt-status",
			attemptId: "a1",
			taskId: "t1",
			status: { kind: "reported" },
		});
		expect(result.kind).toBe("rejected");
	});
});
