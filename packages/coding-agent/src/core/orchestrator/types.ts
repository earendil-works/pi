/**
 * Domain types for the orchestrator: plans, tasks, attempts, reports, evidence.
 *
 * Every state value is a tagged union with a `kind` field. Plans and task
 * specs are immutable once appended; runtime state changes only through
 * OrchestratorStore entries.
 */

import type { JsonValue } from "@earendil-works/pi-ai";

export type PlanId = string;
export type TaskId = string;
export type AttemptId = string;
export type ArtifactId = string;
export type EvidenceId = string;
export type CommitSha = string;

/** A question the orchestrator asks a person; the answer resumes the task. */
export interface Question {
	text: string;
	options?: string[];
}

/** One named assertion in an external contract check. */
export interface AssertionResult {
	name: string;
	pass: boolean;
	detail?: string;
}

export type TaskKind = "implement" | "verify" | "integrate" | "investigate";

/** A frozen plan: requirement, base commit, and the task graph. */
export interface Plan {
	id: PlanId;
	requirement: string;
	baseCommit: CommitSha;
	policyVersion: number;
	tasks: TaskSpec[];
}

/** An immutable task specification. Workers may read it, never change it. */
export interface TaskSpec {
	id: TaskId;
	kind: TaskKind;
	title: string;
	dependsOn: TaskId[];
	/** Repo-relative paths the task may write. */
	writeScope: string[];
	acceptance: Acceptance;
	budget: Budget;
}

/** One internal check: a command run by the verifier. */
export interface CommandCheck {
	name: string;
	command: string;
	timeoutMs: number;
}

/** One external check: call an interface and assert on the response. */
export interface ContractCheck {
	name: string;
	request: {
		method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
		url: string;
		headers?: Record<string, string>;
		body?: JsonValue;
	};
	expect: {
		status?: number;
		jsonSchema?: JsonValue;
		assertions: AssertionResult[];
	};
	/** Secret names only; the verifier resolves values. */
	secrets: string[];
	idempotencyKey?: string;
}

export interface Acceptance {
	commands: CommandCheck[];
	contracts: ContractCheck[];
	/** Paths that must never change, even inside writeScope. */
	protectedPaths: string[];
	/** Allowed failing runs before a check counts as flaky. */
	flakyReruns: number;
}

export interface Budget {
	maxMinutes: number;
	maxTurns: number;
	maxCostUsd: number;
}

export type TaskStatus =
	| { kind: "blocked"; on: TaskId[] }
	| { kind: "ready" }
	| { kind: "running"; attemptId: AttemptId }
	| { kind: "verifying"; attemptId: AttemptId }
	| { kind: "needs-person"; question: Question }
	| { kind: "done"; commit: CommitSha }
	| { kind: "failed"; reason: FailureReason }
	| { kind: "cancelled"; reason: string };

export type AttemptStatus =
	| { kind: "queued" }
	| { kind: "preparing" }
	| { kind: "running" }
	| { kind: "reported" }
	| { kind: "ended"; outcome: AttemptOutcome };

export type AttemptOutcome =
	| { kind: "reported" }
	| { kind: "no-report" }
	| { kind: "crashed"; detail: string }
	| { kind: "timed-out" }
	| { kind: "aborted" };

export type Report =
	| { kind: "progress"; note: string }
	| {
			kind: "ready";
			summary: string;
			commit: CommitSha;
			evidence: EvidenceId[];
			artifacts: ArtifactId[];
	  }
	| { kind: "blocked"; question: Question }
	| { kind: "failed"; reason: FailureReason; evidence: EvidenceId[] }
	| { kind: "dropped"; reason: string };

export type FailureReason =
	| { kind: "product"; detail: string }
	| { kind: "contract"; detail: string }
	| { kind: "environment"; detail: string }
	| { kind: "budget"; detail: string };

export type Evidence =
	| {
			kind: "command";
			command: string;
			cwd: string;
			commit: CommitSha;
			exitCode: number;
			durationMs: number;
			stdout: ArtifactId;
			stderr: ArtifactId;
	  }
	| {
			kind: "contract";
			name: string;
			commit: CommitSha;
			request: ArtifactId;
			response: ArtifactId;
			assertions: AssertionResult[];
			outcome: "pass" | "fail" | "inconclusive";
	  };

export type Verdict =
	| { kind: "pass"; evidence: EvidenceId[] }
	| { kind: "fail"; evidence: EvidenceId[]; reason: FailureReason }
	| { kind: "inconclusive"; evidence: EvidenceId[]; retryAfterMs: number };

/**
 * One append-only checkpoint entry. Entries are immutable; a restart replays
 * them in order to rebuild the snapshot.
 */
export type OrcEntry =
	| { kind: "plan"; plan: Plan }
	| { kind: "task-status"; taskId: TaskId; status: TaskStatus }
	| { kind: "attempt-status"; attemptId: AttemptId; taskId: TaskId; status: AttemptStatus }
	| { kind: "report"; attemptId: AttemptId; taskId: TaskId; report: Report }
	| { kind: "verdict"; attemptId: AttemptId; taskId: TaskId; verdict: Verdict };

/** An entry as stored on disk, with the append timestamp. */
export type StoredOrcEntry = OrcEntry & { timestamp: string };
