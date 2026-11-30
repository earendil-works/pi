/**
 * Verification for orchestrator attempts.
 *
 * The verifier never trusts a worker's own test run. It checks a detached
 * checkout at the reported commit, re-runs the acceptance commands, and
 * compares the changed paths against the task's write scope.
 */

import { execCommand } from "../exec.ts";
import { type BashOperations, createLocalBashOperations } from "../tools/bash.ts";
import type { ArtifactStore } from "./artifacts.ts";
import type { CommandCheck, CommitSha, Evidence, EvidenceId, TaskSpec, Verdict } from "./types.ts";

const GIT_TIMEOUT_MS = 60_000;

/** Inputs for verifying one attempt. */
export interface VerifyAttemptOptions {
	repoRoot: string;
	/** Detached checkout of `commit`, created by the caller. */
	checkoutDir: string;
	baseCommit: CommitSha;
	commit: CommitSha;
	task: TaskSpec;
	artifacts: ArtifactStore;
	/** Shell used for acceptance commands. Defaults to the local shell. */
	shell?: BashOperations;
}

function normalizePath(path: string): string {
	return path.replaceAll("\\", "/").replace(/^\.\//, "");
}

function pathInScope(path: string, scopes: string[]): boolean {
	for (const scope of scopes) {
		const normalized = normalizePath(scope).replace(/\/+$/, "");
		if (normalized === "" || normalized === ".") return true;
		if (path === normalized || path.startsWith(`${normalized}/`)) return true;
	}
	return false;
}

interface CommandRun {
	evidence: EvidenceId;
	passed: boolean;
}

async function runCommandCheck(
	check: CommandCheck,
	cwd: string,
	commit: CommitSha,
	shell: BashOperations,
	artifacts: ArtifactStore,
): Promise<CommandRun> {
	const chunks: Buffer[] = [];
	const started = Date.now();
	let exitCode = 1;
	try {
		const result = await shell.exec(check.command, cwd, {
			onData: (data) => chunks.push(data),
			timeout: check.timeoutMs / 1000,
		});
		exitCode = result.exitCode ?? 1;
	} catch (error) {
		chunks.push(Buffer.from(error instanceof Error ? error.message : String(error)));
	}
	const output = Buffer.concat(chunks).toString("utf8");
	const evidence: Evidence = {
		kind: "command",
		command: check.command,
		cwd,
		commit,
		exitCode,
		durationMs: Date.now() - started,
		stdout: artifacts.put(output),
		stderr: artifacts.put(""),
	};
	return { evidence: artifacts.putJson(evidence), passed: exitCode === 0 };
}

/** Run a check, retrying a failing command up to `flakyReruns` times. */
async function runWithReruns(
	check: CommandCheck,
	cwd: string,
	commit: CommitSha,
	task: TaskSpec,
	shell: BashOperations,
	artifacts: ArtifactStore,
	evidence: EvidenceId[],
): Promise<boolean> {
	let passed = false;
	for (let attempt = 0; attempt <= task.acceptance.flakyReruns; attempt++) {
		const run = await runCommandCheck(check, cwd, commit, shell, artifacts);
		evidence.push(run.evidence);
		if (run.passed) {
			passed = true;
			break;
		}
	}
	return passed;
}

/** Names changed between two commits, as repo-relative paths. */
export async function changedPaths(repoRoot: string, baseCommit: CommitSha, commit: CommitSha): Promise<string[]> {
	const result = await execCommand("git", ["diff", "--name-only", `${baseCommit}..${commit}`], repoRoot, {
		timeout: GIT_TIMEOUT_MS,
	});
	if (result.code !== 0) {
		throw new Error(`git diff failed: ${result.stderr.trim() || result.stdout.trim()}`);
	}
	return result.stdout
		.split("\n")
		.map((line) => normalizePath(line.trim()))
		.filter((line) => line !== "");
}

/**
 * Verify one attempt: write scope first, then every acceptance command on the
 * exact commit. External contract checks are not implemented yet; a task with
 * contracts gets an inconclusive verdict instead of a false pass.
 */
export async function verifyAttempt(options: VerifyAttemptOptions): Promise<Verdict> {
	const shell = options.shell ?? createLocalBashOperations();
	const evidence: EvidenceId[] = [];

	const changed = await changedPaths(options.repoRoot, options.baseCommit, options.commit);
	const protectedPaths = options.task.acceptance.protectedPaths.map(normalizePath);
	const violations = changed.filter(
		(path) => !pathInScope(path, options.task.writeScope) || pathInScope(path, protectedPaths),
	);
	const diffEvidence: Evidence = {
		kind: "command",
		command: `git diff --name-only ${options.baseCommit}..${options.commit}`,
		cwd: options.repoRoot,
		commit: options.commit,
		exitCode: 0,
		durationMs: 0,
		stdout: options.artifacts.put(changed.join("\n")),
		stderr: options.artifacts.put(""),
	};
	evidence.push(options.artifacts.putJson(diffEvidence));

	if (violations.length > 0) {
		return {
			kind: "fail",
			evidence,
			reason: { kind: "product", detail: `write scope violations: ${violations.join(", ")}` },
		};
	}

	const failedChecks: string[] = [];
	for (const check of options.task.acceptance.commands) {
		const passed = await runWithReruns(
			check,
			options.checkoutDir,
			options.commit,
			options.task,
			shell,
			options.artifacts,
			evidence,
		);
		if (!passed) failedChecks.push(check.name);
	}

	if (failedChecks.length > 0) {
		return {
			kind: "fail",
			evidence,
			reason: { kind: "product", detail: `failed checks: ${failedChecks.join(", ")}` },
		};
	}

	if (options.task.acceptance.contracts.length > 0) {
		return { kind: "inconclusive", evidence, retryAfterMs: 0 };
	}

	return { kind: "pass", evidence };
}
