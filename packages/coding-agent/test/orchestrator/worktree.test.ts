import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { execCommand } from "../../src/core/exec.ts";
import {
	createVerifierWorktree,
	createWorkerWorktree,
	removeWorktree,
	resolveCommit,
	sanitizeRefSegment,
} from "../../src/core/orchestrator/worktree.ts";

const dirs: string[] = [];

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

async function makeRepo(): Promise<string> {
	const repo = tempDir("orc-worktree-");
	await git(repo, ["init"]);
	await git(repo, ["config", "user.email", "test@example.com"]);
	await git(repo, ["config", "user.name", "Test"]);
	writeFileSync(join(repo, "file.txt"), "hello\n");
	await git(repo, ["add", "."]);
	await git(repo, ["commit", "-m", "init"]);
	return repo;
}

describe("sanitizeRefSegment", () => {
	it("makes plan ids safe for branches and paths", () => {
		expect(sanitizeRefSegment("plan: blog/1")).toBe("plan-blog-1");
		expect(sanitizeRefSegment("")).toBe("plan");
	});
});

describe("worktree", () => {
	it("creates a branch worktree at the base commit", async () => {
		const repo = await makeRepo();
		const worktreesDir = tempDir("orc-worktrees-");
		const commit = await resolveCommit(repo, "HEAD");
		const handle = await createWorkerWorktree({
			repoRoot: repo,
			worktreesDir,
			attemptId: "t1-1",
			branch: "agent/t1-1",
			baseCommit: commit,
		});
		expect(existsSync(join(handle.path, "file.txt"))).toBe(true);
		const branch = await git(handle.path, ["rev-parse", "--abbrev-ref", "HEAD"]);
		expect(branch).toBe("agent/t1-1");
		expect(await resolveCommit(handle.path, "HEAD")).toBe(commit);
	});

	it("creates a detached verifier worktree at an exact commit", async () => {
		const repo = await makeRepo();
		const worktreesDir = tempDir("orc-worktrees-");
		const commit = await resolveCommit(repo, "HEAD");
		const handle = await createVerifierWorktree({ repoRoot: repo, worktreesDir, attemptId: "t1-1", commit });
		expect(existsSync(join(handle.path, "file.txt"))).toBe(true);
		expect(await resolveCommit(handle.path, "HEAD")).toBe(commit);
		const branch = await git(handle.path, ["rev-parse", "--abbrev-ref", "HEAD"]);
		expect(branch).toBe("HEAD");
	});

	it("removes a worktree and prunes it from git", async () => {
		const repo = await makeRepo();
		const worktreesDir = tempDir("orc-worktrees-");
		const commit = await resolveCommit(repo, "HEAD");
		const handle = await createWorkerWorktree({
			repoRoot: repo,
			worktreesDir,
			attemptId: "t1-1",
			branch: "agent/t1-1",
			baseCommit: commit,
		});
		await removeWorktree(repo, handle.path);
		expect(existsSync(handle.path)).toBe(false);
		const list = await git(repo, ["worktree", "list", "--porcelain"]);
		expect(list).not.toContain(handle.path);
	});
});
