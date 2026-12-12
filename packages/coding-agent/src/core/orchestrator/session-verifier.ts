/**
 * Production verifier runner: checks out the reported commit in a detached
 * worktree, runs the acceptance checks there, and removes the worktree.
 */

import type { ArtifactStore } from "./artifacts.ts";
import type { VerifierRunner } from "./scheduler.ts";
import type { CommitSha } from "./types.ts";
import { verifyAttempt } from "./verifier.ts";
import { createVerifierWorktree, removeWorktree, sanitizeRefSegment } from "./worktree.ts";

export interface RepositoryVerifierOptions {
	repoRoot: string;
	worktreesDir: string;
	planId: string;
	baseCommit: CommitSha;
	artifacts: ArtifactStore;
	/** Keep verifier worktrees for inspection. Default false. */
	keepWorktrees?: boolean;
}

/** Create the production verifier runner. */
export function createRepositoryVerifier(options: RepositoryVerifierOptions): VerifierRunner {
	return {
		async verify({ task, attemptId, commit, baseCommit, onProgress }) {
			const worktree = await createVerifierWorktree({
				repoRoot: options.repoRoot,
				worktreesDir: options.worktreesDir,
				attemptId: `${sanitizeRefSegment(options.planId)}-${attemptId}`,
				commit,
			});
			try {
				return await verifyAttempt({
					repoRoot: options.repoRoot,
					checkoutDir: worktree.path,
					baseCommit: baseCommit ?? options.baseCommit,
					commit,
					task,
					artifacts: options.artifacts,
					onProgress,
				});
			} finally {
				if (!options.keepWorktrees) {
					await removeWorktree(options.repoRoot, worktree.path).catch(() => {});
				}
			}
		},
	};
}
