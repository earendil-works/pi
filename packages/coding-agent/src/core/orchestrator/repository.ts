/**
 * Repository preparation for the orchestrator.
 *
 * Git is the execution substrate: workers need isolated worktrees and the
 * verifier needs exact commits. These helpers detect a repository, resolve
 * its top level, and create the first commit when asked.
 */

import { execCommand } from "../exec.ts";

const GIT_TIMEOUT_MS = 60_000;

async function git(dir: string, args: string[]): Promise<{ ok: boolean; stdout: string; stderr: string }> {
	const result = await execCommand("git", args, dir, { timeout: GIT_TIMEOUT_MS });
	return { ok: result.code === 0, stdout: result.stdout.trim(), stderr: result.stderr.trim() };
}

/** The repository top level containing `dir`, or undefined outside a work tree. */
export async function findRepositoryRoot(dir: string): Promise<string | undefined> {
	const result = await git(dir, ["rev-parse", "--show-toplevel"]);
	return result.ok && result.stdout !== "" ? result.stdout : undefined;
}

/** Whether the repository has at least one commit. */
export async function hasCommits(repoRoot: string): Promise<boolean> {
	return (await git(repoRoot, ["rev-parse", "--verify", "HEAD"])).ok;
}

/**
 * Create an empty initial commit without changing the user's git identity.
 * Worktrees require a commit, so a fresh repository needs one before a plan
 * can run.
 */
export async function createInitialCommit(repoRoot: string): Promise<void> {
	const result = await git(repoRoot, [
		"-c",
		"user.name=orchestrator",
		"-c",
		"user.email=orchestrator@localhost",
		"commit",
		"--allow-empty",
		"-m",
		"orchestrate: initial commit",
	]);
	if (!result.ok) throw new Error(`git commit failed: ${result.stderr || result.stdout}`);
}

/**
 * Initialize a repository in `dir` and ensure it has a commit. Returns the
 * repository root. Calling it on an existing repository only creates the
 * initial commit when one is missing.
 */
export async function initializeRepository(dir: string): Promise<string> {
	const result = await git(dir, ["init"]);
	if (!result.ok) throw new Error(`git init failed: ${result.stderr || result.stdout}`);
	const root = await findRepositoryRoot(dir);
	if (root === undefined) throw new Error(`git init succeeded but ${dir} is not a work tree`);
	if (!(await hasCommits(root))) await createInitialCommit(root);
	return root;
}
