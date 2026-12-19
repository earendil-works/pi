import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openPlanState } from "../../src/core/orchestrator/state.ts";
import type { Plan } from "../../src/core/orchestrator/types.ts";

const dirs: string[] = [];

function tempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "orc-state-"));
	dirs.push(dir);
	return dir;
}

afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function makePlan(id = "p1", taskId = "scaffold"): Plan {
	return {
		id,
		requirement: "demo",
		baseCommit: "abc123",
		policyVersion: 1,
		tasks: [
			{
				id: taskId,
				kind: "implement",
				title: taskId,
				dependsOn: [],
				writeScope: ["src"],
				acceptance: { commands: [], contracts: [], protectedPaths: [], flakyReruns: 0 },
				budget: { maxMinutes: 10, maxTurns: 20, maxCostUsd: 1 },
			},
		],
	};
}

describe("openPlanState", () => {
	it("reuses the state when the plan is identical", () => {
		const dir = tempDir();
		const plan = makePlan();
		const first = openPlanState(dir, plan);
		const append = first.store.append({ kind: "plan", plan });
		expect(append.kind).toBe("appended");

		const second = openPlanState(dir, plan);
		expect(second.archivedPath).toBeUndefined();
		expect(second.store.snapshot().plans.p1).toEqual(plan);
	});

	it("archives the old state when the same plan id has different tasks", () => {
		const dir = tempDir();
		const plan = makePlan();
		const first = openPlanState(dir, plan);
		first.store.append({ kind: "plan", plan });
		first.store.append({ kind: "task-status", taskId: "scaffold", status: { kind: "ready" } });

		const changed = makePlan("p1", "scaffold-node-ts");
		const second = openPlanState(dir, changed);
		expect(second.archivedPath).toBeDefined();
		expect(second.store.entryCount).toBe(0);
		expect(readdirSync(dir).some((name) => name.startsWith("state-") && name !== "state.jsonl")).toBe(true);
	});

	it("archives the old state when the plan id changes", () => {
		const dir = tempDir();
		const first = openPlanState(dir, makePlan("p1"));
		first.store.append({ kind: "plan", plan: makePlan("p1") });

		const second = openPlanState(dir, makePlan("p2"));
		expect(second.archivedPath).toBeDefined();
		expect(second.store.entryCount).toBe(0);
	});
});
