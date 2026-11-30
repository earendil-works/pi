import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { execCommand } from "../../src/core/exec.ts";
import { loadPlanFile, parsePlanJson } from "../../src/core/orchestrator/plan-file.ts";

const dirs: string[] = [];

function tempDir(prefix: string): string {
	const dir = mkdtempSync(join(tmpdir(), prefix));
	dirs.push(dir);
	return dir;
}

afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function makePlanValue() {
	const tasks: Array<Record<string, unknown>> = [
		{
			id: "api",
			kind: "implement",
			title: "users API",
			dependsOn: [],
			writeScope: ["src/api"],
			acceptance: {
				commands: [{ name: "test", command: "npm test", timeoutMs: 600000 }],
				contracts: [],
				protectedPaths: [],
				flakyReruns: 0,
			},
			budget: { maxMinutes: 30, maxTurns: 50, maxCostUsd: 5 },
		},
	];
	return {
		id: "plan-1",
		requirement: "add users",
		baseCommit: "HEAD",
		policyVersion: 1,
		tasks,
	};
}

async function makeRepo(): Promise<string> {
	const repo = tempDir("orc-plan-file-");
	const run = async (args: string[]) => {
		const result = await execCommand("git", args, repo);
		if (result.code !== 0) throw new Error(result.stderr);
	};
	await run(["init"]);
	await run(["config", "user.email", "test@example.com"]);
	await run(["config", "user.name", "Test"]);
	writeFileSync(join(repo, "README.md"), "repo\n");
	await run(["add", "."]);
	await run(["commit", "-m", "init"]);
	return repo;
}

describe("parsePlanJson", () => {
	it("parses a valid plan and defaults the base commit to HEAD", () => {
		const plan = parsePlanJson(makePlanValue());
		expect(plan.id).toBe("plan-1");
		expect(plan.baseCommit).toBe("HEAD");
		expect(plan.tasks[0]?.writeScope).toEqual(["src/api"]);
		expect(plan.tasks[0]?.acceptance.commands).toHaveLength(1);
	});

	it("rejects a value that is not an object", () => {
		expect(() => parsePlanJson([])).toThrow("plan must be an object");
	});

	it("rejects a missing task list", () => {
		const value = { ...makePlanValue(), tasks: undefined };
		expect(() => parsePlanJson(value)).toThrow("plan.tasks must be an array");
	});

	it("rejects an unknown task kind", () => {
		const value = makePlanValue();
		value.tasks[0] = { ...value.tasks[0], kind: "deploy" };
		expect(() => parsePlanJson(value)).toThrow("kind is not a task kind");
	});

	it("ignores contract entries when contracts are not allowed", () => {
		const value = makePlanValue();
		const acceptance = (value.tasks[0] as Record<string, unknown>).acceptance as Record<string, unknown>;
		acceptance.contracts = [null];
		const plan = parsePlanJson(value, { allowContracts: false });
		expect(plan.tasks[0]?.acceptance.contracts).toEqual([]);
	});

	it("defaults a missing acceptance block", () => {
		const value = makePlanValue();
		delete (value.tasks[0] as Record<string, unknown>).acceptance;
		const plan = parsePlanJson(value);
		expect(plan.tasks[0]?.acceptance).toEqual({ commands: [], contracts: [], protectedPaths: [], flakyReruns: 0 });
	});

	it("adds lockfiles to a task that writes package.json", () => {
		const value = makePlanValue();
		value.tasks[0] = { ...value.tasks[0], writeScope: ["package.json", "src"] };
		const plan = parsePlanJson(value);
		expect(plan.tasks[0]?.writeScope).toEqual([
			"package.json",
			"src",
			"package-lock.json",
			"pnpm-lock.yaml",
			"yarn.lock",
		]);
	});

	it("loads a plan file while ignoring contract entries", async () => {
		const repo = await makeRepo();
		const value = makePlanValue();
		const acceptance = (value.tasks[0] as Record<string, unknown>).acceptance as Record<string, unknown>;
		acceptance.contracts = [null];
		const path = join(repo, "plan.json");
		writeFileSync(path, JSON.stringify(value));
		const plan = await loadPlanFile(path, repo);
		expect(plan.tasks[0]?.acceptance.contracts).toEqual([]);
	});

	it("rejects a plan with a dependency cycle", () => {
		const value = makePlanValue();
		value.tasks = [
			{ ...value.tasks[0], id: "a", dependsOn: ["b"], writeScope: ["src/a"] },
			{ ...value.tasks[0], id: "b", dependsOn: ["a"], writeScope: ["src/b"] },
		];
		expect(() => parsePlanJson(value)).toThrow("dependency cycle");
	});
});

describe("loadPlanFile", () => {
	it("resolves HEAD to the repository commit", async () => {
		const repo = await makeRepo();
		const path = join(repo, "plan.json");
		writeFileSync(path, JSON.stringify(makePlanValue()));
		const plan = await loadPlanFile(path, repo);
		const head = await execCommand("git", ["rev-parse", "HEAD"], repo);
		expect(plan.baseCommit).toBe(head.stdout.trim());
	});

	it("reports invalid JSON", async () => {
		const repo = await makeRepo();
		const path = join(repo, "plan.json");
		writeFileSync(path, "{not json");
		await expect(loadPlanFile(path, repo)).rejects.toThrow("not valid JSON");
	});
});
