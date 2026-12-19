import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { execCommand } from "../../src/core/exec.ts";
import { ArtifactStore } from "../../src/core/orchestrator/artifacts.ts";
import type { Acceptance, CommandCheck, TaskSpec } from "../../src/core/orchestrator/types.ts";
import { verifyAttempt } from "../../src/core/orchestrator/verifier.ts";
import { createVerifierWorktree } from "../../src/core/orchestrator/worktree.ts";

const dirs: string[] = [];
let verifyCounter = 0;

function tempDir(prefix: string): string {
	const dir = mkdtempSync(join(tmpdir(), prefix));
	dirs.push(dir);
	return dir;
}

afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function git(cwd: string, args: string[]): Promise<string> {
	const result = await execCommand("git", args, cwd);
	if (result.code !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr || result.stdout}`);
	return result.stdout.trim();
}

async function makeRepo(): Promise<{ repo: string; base: string; worktreesDir: string }> {
	const repo = tempDir("orc-verify-");
	await git(repo, ["init"]);
	await git(repo, ["config", "user.email", "test@example.com"]);
	await git(repo, ["config", "user.name", "Test"]);
	writeFileSync(join(repo, "src-a.txt"), "a\n");
	writeFileSync(join(repo, "secret.txt"), "secret\n");
	writeFileSync(join(repo, "other.txt"), "other\n");
	await git(repo, ["add", "."]);
	await git(repo, ["commit", "-m", "base"]);
	return { repo, base: await git(repo, ["rev-parse", "HEAD"]), worktreesDir: tempDir("orc-verify-wt-") };
}

function makeTask(overrides: Partial<Acceptance> = {}, writeScope: string[] = ["src-a.txt"]): TaskSpec {
	const acceptance: Acceptance = {
		commands: [],
		contracts: [],
		protectedPaths: [],
		flakyReruns: 0,
		...overrides,
	};
	return {
		id: "t1",
		kind: "implement",
		title: "task",
		dependsOn: [],
		writeScope,
		acceptance,
		budget: { maxMinutes: 10, maxTurns: 20, maxCostUsd: 1 },
	};
}

const passCheck: CommandCheck = { name: "pass", command: 'node -e "process.exit(0)"', timeoutMs: 10_000 };
const failCheck: CommandCheck = { name: "fail", command: 'node -e "process.exit(1)"', timeoutMs: 10_000 };

async function commitFile(repo: string, path: string, content: string, message: string): Promise<string> {
	writeFileSync(join(repo, path), content);
	await git(repo, ["add", path]);
	await git(repo, ["commit", "-m", message]);
	return git(repo, ["rev-parse", "HEAD"]);
}

async function verifyAt(repo: string, worktreesDir: string, baseCommit: string, commit: string, task: TaskSpec) {
	const attemptId = `verify-${++verifyCounter}`;
	const worktree = await createVerifierWorktree({ repoRoot: repo, worktreesDir, attemptId, commit });
	return verifyAttempt({
		repoRoot: repo,
		checkoutDir: worktree.path,
		baseCommit,
		commit,
		task,
		artifacts: ArtifactStore.open(join(worktreesDir, "artifacts")),
	});
}

describe("verifyAttempt", () => {
	it("passes when checks pass and changes stay in scope", async () => {
		const { repo, base, worktreesDir } = await makeRepo();
		const commit = await commitFile(repo, "src-a.txt", "changed\n", "change a");
		const verdict = await verifyAt(repo, worktreesDir, base, commit, makeTask({ commands: [passCheck] }));
		expect(verdict.kind).toBe("pass");
		expect(verdict.evidence.length).toBeGreaterThan(0);
	});

	it("fails when a command fails", async () => {
		const { repo, base, worktreesDir } = await makeRepo();
		const commit = await commitFile(repo, "src-a.txt", "changed\n", "change a");
		const verdict = await verifyAt(repo, worktreesDir, base, commit, makeTask({ commands: [failCheck] }));
		expect(verdict.kind).toBe("fail");
		expect(verdict.kind === "fail" ? verdict.reason.detail : "").toContain("failed checks: fail");
	});

	it("fails when the commit changes paths outside the write scope", async () => {
		const { repo, base, worktreesDir } = await makeRepo();
		const commit = await commitFile(repo, "other.txt", "outside\n", "change other");
		const verdict = await verifyAt(repo, worktreesDir, base, commit, makeTask());
		expect(verdict.kind).toBe("fail");
		expect(verdict.kind === "fail" ? verdict.reason.detail : "").toContain("other.txt");
	});

	it("fails when the commit touches a protected path", async () => {
		const { repo, base, worktreesDir } = await makeRepo();
		const commit = await commitFile(repo, "secret.txt", "leaked\n", "change secret");
		const task = makeTask({ protectedPaths: ["secret.txt"] }, ["."]);
		const verdict = await verifyAt(repo, worktreesDir, base, commit, task);
		expect(verdict.kind).toBe("fail");
	});

	it("fails a command that exceeds its timeout", async () => {
		const { repo, base, worktreesDir } = await makeRepo();
		const commit = await commitFile(repo, "src-a.txt", "changed\n", "change a");
		const slow: CommandCheck = {
			name: "slow",
			command: 'node -e "setTimeout(() => {}, 60000)"',
			timeoutMs: 100,
		};
		const verdict = await verifyAt(repo, worktreesDir, base, commit, makeTask({ commands: [slow] }));
		expect(verdict.kind).toBe("fail");
	});

	it("passes a flaky check when a rerun succeeds", async () => {
		const { repo, base, worktreesDir } = await makeRepo();
		const commit = await commitFile(repo, "src-a.txt", "changed\n", "change a");
		const flaky: CommandCheck = {
			name: "flaky",
			command:
				"node -e \"const fs=require('fs');const n=fs.existsSync('count.txt')?Number(fs.readFileSync('count.txt','utf8')):0;fs.writeFileSync('count.txt',String(n+1));process.exit(n===0?1:0)\"",
			timeoutMs: 10_000,
		};
		const verdict = await verifyAt(repo, worktreesDir, base, commit, makeTask({ commands: [flaky], flakyReruns: 1 }));
		expect(verdict.kind).toBe("pass");
	});

	it("is inconclusive while external contracts are not implemented", async () => {
		const { repo, base, worktreesDir } = await makeRepo();
		const commit = await commitFile(repo, "src-a.txt", "changed\n", "change a");
		const task = makeTask({
			commands: [passCheck],
			contracts: [
				{
					name: "users",
					request: { method: "GET", url: "http://127.0.0.1:1/users" },
					expect: { status: 200, assertions: [] },
					secrets: [],
				},
			],
		});
		const verdict = await verifyAt(repo, worktreesDir, base, commit, task);
		expect(verdict.kind).toBe("inconclusive");
	});
});
