import { describe, expect, it } from "vitest";
import {
	initialStatuses,
	readyTaskIds,
	scopePathsOverlap,
	topologicalOrder,
	validatePlan,
} from "../../src/core/orchestrator/plan.ts";
import type { Plan, TaskSpec } from "../../src/core/orchestrator/types.ts";

function makeTask(overrides: Partial<TaskSpec> = {}): TaskSpec {
	return {
		id: "t1",
		kind: "implement",
		title: "task t1",
		dependsOn: [],
		writeScope: ["src/a"],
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
		requirement: "test requirement",
		baseCommit: "abc123",
		policyVersion: 1,
		tasks,
	};
}

describe("scopePathsOverlap", () => {
	it("treats equal paths as overlapping", () => {
		expect(scopePathsOverlap("src/a", "src/a")).toBe(true);
	});

	it("treats a directory prefix as overlapping", () => {
		expect(scopePathsOverlap("src/a", "src/a/b.ts")).toBe(true);
		expect(scopePathsOverlap("src/a/b.ts", "src/a")).toBe(true);
	});

	it("treats distinct paths as disjoint", () => {
		expect(scopePathsOverlap("src/a", "src/b")).toBe(false);
		expect(scopePathsOverlap("src/ab", "src/a")).toBe(false);
	});

	it("normalizes backslashes and trailing slashes", () => {
		expect(scopePathsOverlap("src\\a\\", "src/a/b.ts")).toBe(true);
	});
});

describe("validatePlan", () => {
	it("accepts a valid plan without issues", () => {
		const plan = makePlan([
			makeTask({ id: "t1", writeScope: ["src/a"] }),
			makeTask({ id: "t2", dependsOn: ["t1"], writeScope: ["src/b"] }),
		]);
		expect(validatePlan(plan)).toEqual([]);
	});

	it("rejects duplicate task ids", () => {
		const plan = makePlan([makeTask({ id: "t1" }), makeTask({ id: "t1", writeScope: ["src/b"] })]);
		const issues = validatePlan(plan);
		expect(issues.some((issue) => issue.kind === "duplicate-task")).toBe(true);
	});

	it("rejects unknown dependencies", () => {
		const plan = makePlan([makeTask({ id: "t1", dependsOn: ["missing"] })]);
		const issues = validatePlan(plan);
		expect(issues.some((issue) => issue.kind === "unknown-dependency")).toBe(true);
	});

	it("rejects dependency cycles", () => {
		const plan = makePlan([
			makeTask({ id: "t1", dependsOn: ["t2"], writeScope: ["src/a"] }),
			makeTask({ id: "t2", dependsOn: ["t1"], writeScope: ["src/b"] }),
		]);
		const issues = validatePlan(plan);
		expect(issues.some((issue) => issue.kind === "cycle")).toBe(true);
	});

	it("rejects overlapping write scopes between unordered tasks", () => {
		const plan = makePlan([
			makeTask({ id: "t1", writeScope: ["src/shared"] }),
			makeTask({ id: "t2", writeScope: ["src/shared/util.ts"] }),
		]);
		const issues = validatePlan(plan);
		expect(issues.some((issue) => issue.kind === "overlapping-write-scope")).toBe(true);
	});

	it("accepts overlapping write scopes when ordered by a dependency", () => {
		const plan = makePlan([
			makeTask({ id: "t1", writeScope: ["src/shared"] }),
			makeTask({ id: "t2", dependsOn: ["t1"], writeScope: ["src/shared/util.ts"] }),
		]);
		expect(validatePlan(plan)).toEqual([]);
	});

	it("rejects an implement task without a write scope", () => {
		const plan = makePlan([makeTask({ id: "t1", writeScope: [] })]);
		const issues = validatePlan(plan);
		expect(issues.some((issue) => issue.kind === "empty-write-scope")).toBe(true);
	});

	it("allows an investigate task without a write scope", () => {
		const plan = makePlan([makeTask({ id: "t1", kind: "investigate", writeScope: [] })]);
		expect(validatePlan(plan)).toEqual([]);
	});

	it("rejects invalid budgets and command checks", () => {
		const plan = makePlan([
			makeTask({ id: "t1", budget: { maxMinutes: 0, maxTurns: 20, maxCostUsd: 1 } }),
			makeTask({
				id: "t2",
				writeScope: ["src/b"],
				acceptance: {
					commands: [{ name: "", command: "true", timeoutMs: 1000 }],
					contracts: [],
					protectedPaths: [],
					flakyReruns: 0,
				},
			}),
		]);
		const issues = validatePlan(plan);
		expect(issues.some((issue) => issue.kind === "invalid-budget")).toBe(true);
		expect(issues.some((issue) => issue.kind === "invalid-command-check")).toBe(true);
	});
});

describe("topologicalOrder", () => {
	it("orders tasks with dependencies first", () => {
		const plan = makePlan([
			makeTask({ id: "c", dependsOn: ["b"], writeScope: ["src/c"] }),
			makeTask({ id: "a", writeScope: ["src/a"] }),
			makeTask({ id: "b", dependsOn: ["a"], writeScope: ["src/b"] }),
		]);
		const order = topologicalOrder(plan);
		expect(order.indexOf("a")).toBeLessThan(order.indexOf("b"));
		expect(order.indexOf("b")).toBeLessThan(order.indexOf("c"));
		expect(order).toHaveLength(3);
	});

	it("throws on a cyclic plan", () => {
		const plan = makePlan([
			makeTask({ id: "t1", dependsOn: ["t2"], writeScope: ["src/a"] }),
			makeTask({ id: "t2", dependsOn: ["t1"], writeScope: ["src/b"] }),
		]);
		expect(() => topologicalOrder(plan)).toThrow(RangeError);
	});
});

describe("initialStatuses", () => {
	it("marks dependency-free tasks ready and the rest blocked", () => {
		const plan = makePlan([
			makeTask({ id: "t1", writeScope: ["src/a"] }),
			makeTask({ id: "t2", dependsOn: ["t1"], writeScope: ["src/b"] }),
		]);
		const statuses = initialStatuses(plan);
		expect(statuses.t1).toEqual({ kind: "ready" });
		expect(statuses.t2).toEqual({ kind: "blocked", on: ["t1"] });
	});
});

describe("readyTaskIds", () => {
	it("returns blocked tasks whose dependencies are done", () => {
		const plan = makePlan([
			makeTask({ id: "t1", writeScope: ["src/a"] }),
			makeTask({ id: "t2", dependsOn: ["t1"], writeScope: ["src/b"] }),
		]);
		expect(readyTaskIds(plan, { t1: { kind: "done", commit: "abc" } })).toEqual(["t2"]);
		expect(readyTaskIds(plan, { t1: { kind: "running", attemptId: "a1" } })).toEqual([]);
	});

	it("skips tasks that already have a status", () => {
		const plan = makePlan([makeTask({ id: "t1", writeScope: ["src/a"] })]);
		expect(readyTaskIds(plan, { t1: { kind: "running", attemptId: "a1" } })).toEqual([]);
	});
});
