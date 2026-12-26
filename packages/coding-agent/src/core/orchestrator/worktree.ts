/**
 * Git worktree lifecycle for orchestrator attempts.
 *
 * Each worker attempt gets its own branch and directory; each verification
 * gets a detached checkout at an exact commit, so checks never run against a
 * worker's dirty tree.
 */

import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { execCommand } from "../exec.ts";
import type { CommitSha } from "./types.ts";

const GIT_TIMEOUT_MS = 120_000;

/** A checked-out worktree for one attempt or one verification. */
export interface WorktreeHandle {
	path: string;
	branch?: string;
	commit: CommitSha;
}

async function git(repoRoot: string, args: string[]): Promise<string> {
	const result = await execCommand("git", args, repoRoot, { timeout: GIT_TIMEOUT_MS });
	if (result.code !== 0) {
		const detail = result.stderr.trim() || result.stdout.trim() || `exit code ${result.code}`;
		throw new Error(`git ${args.join(" ")} failed: ${detail}`);
	}
	return result.stdout.trim();
}

/** Resolve a revision to its commit sha. */
export async function resolveCommit(repoRoot: string, revision: string): Promise<CommitSha> {
	return git(repoRoot, ["rev-parse", revision]);
}

/** Make a value safe as one git branch or path segment. */
export function sanitizeRefSegment(value: string): string {
	const sanitized = value.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
	return sanitized === "" ? "plan" : sanitized;
}

/** Create a branch worktree for a worker attempt. */
export async function createWorkerWorktree(options: {
	repoRoot: string;
	worktreesDir: string;
	attemptId: string;
	branch: string;
	baseCommit: CommitSha;
}): Promise<WorktreeHandle> {
	const path = join(options.worktreesDir, options.attemptId);
	mkdirSync(dirname(path), { recursive: true });
	await git(options.repoRoot, ["worktree", "add", "-b", options.branch, path, options.baseCommit]);
	return { path, branch: options.branch, commit: options.baseCommit };
}

/** Create a detached worktree at an exact commit, for verification. */
export async function createVerifierWorktree(options: {
	repoRoot: string;
	worktreesDir: string;
	attemptId: string;
	commit: CommitSha;
}): Promise<WorktreeHandle> {
	const path = join(options.worktreesDir, `verify-${options.attemptId}`);
	mkdirSync(dirname(path), { recursive: true });
	await git(options.repoRoot, ["worktree", "add", "--detach", path, options.commit]);
	return { path, commit: options.commit };
}

/** Remove a worktree and its directory, including untracked files. */
export async function removeWorktree(repoRoot: string, worktreePath: string): Promise<void> {
	await git(repoRoot, ["worktree", "remove", "--force", worktreePath]);
	await git(repoRoot, ["worktree", "prune"]);
}
