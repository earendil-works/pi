import { describe, expect, it } from "vitest";
import { formatPlan, formatPlanSummary } from "../../src/core/orchestrator/plan-format.ts";
import type { Plan, TaskSpec } from "../../src/core/orchestrator/types.ts";

function task(overrides: Partial<TaskSpec>): TaskSpec {
	return {
		id: "t1",
		kind: "implement",
		title: "task",
		dependsOn: [],
		writeScope: ["src"],
		acceptance: { commands: [], contracts: [], protectedPaths: [], flakyReruns: 0 },
		budget: { maxMinutes: 10, maxTurns: 20, maxCostUsd: 1 },
		...overrides,
	};
}

function plan(tasks: TaskSpec[]): Plan {
	return { id: "p", requirement: "r", baseCommit: "0123456789abcdef", policyVersion: 1, tasks };
}

describe("formatPlan", () => {
	it("numbers tasks in dependency order and references dependencies by number", () => {
		const text = formatPlan(
			plan([
				task({ id: "notes", title: "notes layer", dependsOn: ["scaffold"], writeScope: ["src/notes"] }),
				task({ id: "scaffold", title: "project scaffold", writeScope: ["package.json", "tsconfig.json"] }),
			]),
		);
		expect(text).toContain("Plan: 2 tasks");
		expect(text).toContain("Base: 01234567");
		expect(text.indexOf("[1] scaffold")).toBeLessThan(text.indexOf("[2] notes"));
		expect(text).toContain("after: [1] scaffold");
		expect(text).toContain("writes: package.json, tsconfig.json");
	});

	it("wraps long write scopes and titles", () => {
		const text = formatPlan(
			plan([
				task({
					id: "long",
					title: "a very long title that should wrap across more than one line in a narrow dialog",
					writeScope: ["src/a", "src/b", "src/c", "src/d", "src/e", "src/f", "src/g"],
				}),
			]),
			40,
		);
		const lines = text.split("\n");
		for (const line of lines) {
			expect(line.length).toBeLessThanOrEqual(40);
		}
		expect(lines.length).toBeGreaterThan(4);
	});

	it("marks read-only tasks", () => {
		const text = formatPlan(plan([task({ id: "read", kind: "investigate", writeScope: [] })]));
		expect(text).toContain("writes: (read-only)");
	});

	it("summarizes tasks without write scopes", () => {
		const text = formatPlanSummary(
			plan([
				task({ id: "scaffold", title: "scaffold" }),
				task({ id: "notes", title: "notes", dependsOn: ["scaffold"] }),
			]),
		);
		expect(text).toContain("[1] scaffold - scaffold");
		expect(text).toContain("[2] notes - notes (after 1)");
		expect(text).not.toContain("writes:");
	});
});
