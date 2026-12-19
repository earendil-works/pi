import { describe, expect, it } from "vitest";
import { parseOrchestrateArgs } from "../../src/cli/orchestrate-args.ts";

describe("parseOrchestrateArgs", () => {
	it("shows help without a subcommand", () => {
		expect(parseOrchestrateArgs([])).toEqual({ kind: "help" });
		expect(parseOrchestrateArgs(["help"])).toEqual({ kind: "help" });
	});

	it("parses run defaults", () => {
		expect(parseOrchestrateArgs(["run"])).toEqual({ kind: "run" });
	});

	it("parses run options", () => {
		expect(
			parseOrchestrateArgs([
				"run",
				"--plan",
				"plan.json",
				"--state",
				".state",
				"--workers",
				"4",
				"--retries",
				"2",
				"--keep-worktrees",
				"--init",
				"--retry-failed",
				"--offline",
			]),
		).toEqual({
			kind: "run",
			planPath: "plan.json",
			stateDir: ".state",
			maxWorkers: 4,
			maxRetries: 2,
			keepWorktrees: true,
			init: true,
			retryFailed: true,
		});
	});

	it("rejects invalid worker counts", () => {
		const result = parseOrchestrateArgs(["run", "--workers", "0"]);
		expect(result.kind).toBe("error");
	});

	it("requires a requirement for plan", () => {
		const result = parseOrchestrateArgs(["plan"]);
		expect(result).toEqual({ kind: "error", message: "plan requires --requirement" });
	});

	it("parses plan options", () => {
		expect(parseOrchestrateArgs(["plan", "--requirement", "add users", "--out", "p.json", "--init"])).toEqual({
			kind: "plan",
			requirement: "add users",
			outPath: "p.json",
			init: true,
		});
	});

	it("parses validate and status", () => {
		expect(parseOrchestrateArgs(["validate", "plan.json"])).toEqual({ kind: "validate", planPath: "plan.json" });
		expect(parseOrchestrateArgs(["status"])).toEqual({ kind: "status" });
	});

	it("collects retry task ids", () => {
		expect(parseOrchestrateArgs(["run", "--retry-task", "a", "--retry-task", "b"])).toEqual({
			kind: "run",
			retryTasks: ["a", "b"],
		});
	});

	it("rejects unknown options", () => {
		const result = parseOrchestrateArgs(["run", "--nope"]);
		expect(result).toEqual({ kind: "error", message: "unknown option --nope" });
	});
});
