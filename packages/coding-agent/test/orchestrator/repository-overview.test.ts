import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { execCommand } from "../../src/core/exec.ts";
import { buildRepositoryOverview } from "../../src/core/orchestrator/repository-overview.ts";

const dirs: string[] = [];

function tempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "orc-overview-"));
	dirs.push(dir);
	return dir;
}

afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function git(cwd: string, args: string[]): Promise<void> {
	const result = await execCommand("git", args, cwd);
	if (result.code !== 0) throw new Error(result.stderr || result.stdout);
}

async function makeRepo(): Promise<string> {
	const repo = tempDir();
	await git(repo, ["init"]);
	await git(repo, ["config", "user.email", "test@example.com"]);
	await git(repo, ["config", "user.name", "Test"]);
	writeFileSync(join(repo, "package.json"), '{"name":"demo"}\n');
	writeFileSync(join(repo, "README.md"), "# Demo\n");
	writeFileSync(join(repo, "app.ts"), "export const x = 1;\n");
	await git(repo, ["add", "."]);
	await git(repo, ["commit", "-m", "init"]);
	return repo;
}

describe("buildRepositoryOverview", () => {
	it("lists tracked files and includes key documents", async () => {
		const repo = await makeRepo();
		writeFileSync(join(repo, "untracked.txt"), "not tracked\n");
		const overview = await buildRepositoryOverview(repo);
		expect(overview).toContain("Tracked files (3):");
		expect(overview).toContain("app.ts");
		expect(overview).not.toContain("untracked.txt");
		expect(overview).toContain("--- package.json ---");
		expect(overview).toContain('"name":"demo"');
		expect(overview).toContain("--- README.md ---");
	});

	it("caps the file list and says so", async () => {
		const repo = await makeRepo();
		const overview = await buildRepositoryOverview(repo, { maxFiles: 1 });
		expect(overview).toContain("Tracked files (3, first 1):");
	});

	it("truncates large documents", async () => {
		const repo = await makeRepo();
		writeFileSync(join(repo, "README.md"), "x".repeat(1000));
		await git(repo, ["add", "README.md"]);
		await git(repo, ["commit", "-m", "big readme"]);
		const overview = await buildRepositoryOverview(repo, { maxDocumentBytes: 10 });
		expect(overview).toContain("--- README.md ---");
		expect(overview).not.toContain("x".repeat(20));
	});

	it("reports a failed git call", async () => {
		const dir = tempDir();
		const overview = await buildRepositoryOverview(dir);
		expect(overview).toContain("unavailable");
	});
});
