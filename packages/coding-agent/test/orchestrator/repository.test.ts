import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { execCommand } from "../../src/core/exec.ts";
import {
	createInitialCommit,
	findRepositoryRoot,
	hasCommits,
	initializeRepository,
} from "../../src/core/orchestrator/repository.ts";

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
	if (result.code !== 0) throw new Error(result.stderr || result.stdout);
	return result.stdout.trim();
}

describe("repository helpers", () => {
	it("reports a plain directory as outside a repository", async () => {
		const dir = tempDir("orc-repo-");
		expect(await findRepositoryRoot(dir)).toBeUndefined();
	});

	it("initializes a repository with one commit", async () => {
		const dir = tempDir("orc-repo-");
		const root = await initializeRepository(dir);
		expect(await findRepositoryRoot(dir)).toBe(root);
		expect(await hasCommits(root)).toBe(true);
		expect(await git(root, ["rev-list", "--count", "HEAD"])).toBe("1");
	});

	it("does not add a second commit when the repository already has one", async () => {
		const dir = tempDir("orc-repo-");
		const root = await initializeRepository(dir);
		await initializeRepository(dir);
		expect(await git(root, ["rev-list", "--count", "HEAD"])).toBe("1");
	});

	it("finds the root from a subdirectory", async () => {
		const dir = tempDir("orc-repo-");
		const root = await initializeRepository(dir);
		const sub = join(dir, "nested", "dir");
		mkdirSync(sub, { recursive: true });
		expect(await findRepositoryRoot(sub)).toBe(root);
	});

	it("creates the initial commit for an empty repository", async () => {
		const dir = tempDir("orc-repo-");
		await git(dir, ["init"]);
		const root = await findRepositoryRoot(dir);
		if (root === undefined) throw new Error("expected a repository");
		expect(await hasCommits(root)).toBe(false);
		await createInitialCommit(root);
		expect(await hasCommits(root)).toBe(true);
	});

	it("keeps the user's identity untouched", async () => {
		const dir = tempDir("orc-repo-");
		const root = await initializeRepository(dir);
		const name = await git(root, ["log", "-1", "--format=%an"]);
		expect(name).toBe("orchestrator");
		const localName = await execCommand("git", ["config", "--local", "user.name"], root);
		expect(localName.stdout.trim()).toBe("");
	});
});
