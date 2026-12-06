/**
 * Append-only checkpoint store for orchestrator state.
 *
 * Every transition (plan, task status, attempt status, report, verdict) is
 * one JSON line. Reopening the store replays the lines in order and rebuilds
 * the snapshot, so a restart continues from the last checkpoint. Each entry
 * is validated against the rules the domain keeps; a rejected entry changes
 * nothing on disk or in memory.
 */

import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import type {
	AttemptId,
	AttemptStatus,
	OrcEntry,
	Plan,
	PlanId,
	Report,
	StoredOrcEntry,
	TaskId,
	TaskStatus,
	Verdict,
} from "./types.ts";

/** Result of appending one entry. */
export type AppendResult = { kind: "appended"; seq: number } | { kind: "rejected"; reason: string };

/** A point-in-time view of all stored state. Values are treated as immutable. */
export interface OrchestratorSnapshot {
	plans: Record<PlanId, Plan>;
	tasks: Record<TaskId, TaskStatus>;
	attempts: Record<AttemptId, { taskId: TaskId; status: AttemptStatus }>;
	finalReports: Record<AttemptId, Report>;
	verdicts: Record<AttemptId, Verdict>;
}

interface AttemptState {
	taskId: TaskId;
	status: AttemptStatus;
}

interface MutableState {
	plans: Map<PlanId, Plan>;
	taskPlan: Map<TaskId, PlanId>;
	tasks: Map<TaskId, TaskStatus>;
	attempts: Map<AttemptId, AttemptState>;
	finalReports: Map<AttemptId, Report>;
	verdicts: Map<AttemptId, Verdict>;
}

const FINAL_REPORT_KINDS = new Set(["ready", "blocked", "failed", "dropped"]);

function createMutableState(): MutableState {
	return {
		plans: new Map(),
		taskPlan: new Map(),
		tasks: new Map(),
		attempts: new Map(),
		finalReports: new Map(),
		verdicts: new Map(),
	};
}

/** Whether a report is final (one per attempt) or a progress note. */
function isFinalReport(report: Report): boolean {
	return FINAL_REPORT_KINDS.has(report.kind);
}

/** One concrete attempt not ended yet, for the "one live attempt per task" rule. */
function hasLiveAttempt(state: MutableState, taskId: TaskId): boolean {
	for (const attempt of state.attempts.values()) {
		if (attempt.taskId === taskId && attempt.status.kind !== "ended") return true;
	}
	return false;
}

function validatePlan(state: MutableState, plan: Plan): string | null {
	if (!plan.id.trim()) return "plan id must not be empty";
	if (state.plans.has(plan.id)) return `plan ${plan.id} already exists`;
	if (!plan.requirement.trim()) return "plan requirement must not be empty";
	if (!plan.baseCommit.trim()) return "plan baseCommit must not be empty";
	const ids = new Set<TaskId>();
	for (const task of plan.tasks) {
		if (ids.has(task.id)) return `duplicate task id ${task.id}`;
		ids.add(task.id);
	}
	for (const task of plan.tasks) {
		for (const dep of task.dependsOn) {
			if (!ids.has(dep)) return `task ${task.id} depends on unknown task ${dep}`;
		}
		if (task.kind === "implement" && task.writeScope.length === 0) {
			return `implement task ${task.id} needs a writeScope`;
		}
		if (task.budget.maxMinutes < 1 || task.budget.maxTurns < 1 || task.budget.maxCostUsd < 0) {
			return `task ${task.id} has an invalid budget`;
		}
		for (const check of task.acceptance.commands) {
			if (!check.name.trim() || !check.command.trim() || check.timeoutMs < 1) {
				return `task ${task.id} has an invalid command check`;
			}
		}
	}
	return null;
}

function validateTaskStatus(state: MutableState, taskId: TaskId, status: TaskStatus): string | null {
	if (!state.taskPlan.has(taskId)) return `unknown task ${taskId}`;
	const from = state.tasks.get(taskId);
	switch (status.kind) {
		case "blocked":
			if (from !== undefined) return `task ${taskId} already has status ${from.kind}`;
			return null;
		case "ready": {
			if (from === undefined) return null;
			if (from.kind !== "blocked") return `task ${taskId} can only become ready from blocked`;
			for (const dep of from.on) {
				const depStatus = state.tasks.get(dep);
				if (depStatus === undefined || depStatus.kind !== "done") {
					return `task ${taskId} still waits on ${dep}`;
				}
			}
			return null;
		}
		case "running": {
			if (
				from !== undefined &&
				from.kind !== "ready" &&
				from.kind !== "needs-person" &&
				from.kind !== "failed" &&
				from.kind !== "verifying"
			) {
				return `task ${taskId} cannot run from ${from.kind}`;
			}
			const attempt = state.attempts.get(status.attemptId);
			if (!attempt || attempt.taskId !== taskId) return `task ${taskId} has no attempt ${status.attemptId}`;
			const attemptStatus = attempt.status;
			if (attemptStatus.kind === "ended" || attemptStatus.kind === "reported") {
				return `attempt ${status.attemptId} is not running`;
			}
			return null;
		}
		case "verifying": {
			const attempt = state.attempts.get(status.attemptId);
			if (!attempt || attempt.taskId !== taskId) return `task ${taskId} has no attempt ${status.attemptId}`;
			const attemptStatus = attempt.status;
			if (attemptStatus.kind !== "reported" && attemptStatus.kind !== "ended") {
				return `attempt ${status.attemptId} has no final report`;
			}
			return null;
		}
		case "needs-person":
			if (!status.question.text.trim()) return "question text must not be empty";
			return null;
		case "done": {
			if (!status.commit.trim()) return "done requires a commit";
			if (from === undefined || from.kind !== "verifying") {
				return `task ${taskId} must pass verification before done`;
			}
			const verdict = state.verdicts.get(from.attemptId);
			if (verdict === undefined || verdict.kind !== "pass") {
				return `task ${taskId} has no pass verdict for attempt ${from.attemptId}`;
			}
			return null;
		}
		case "failed":
			if (!status.reason.detail.trim()) return "failure reason must have detail";
			return null;
		case "cancelled":
			if (!status.reason.trim()) return "cancelled requires a reason";
			return null;
	}
}

function validateAttemptStatus(
	state: MutableState,
	attemptId: AttemptId,
	taskId: TaskId,
	status: AttemptStatus,
): string | null {
	if (!state.taskPlan.has(taskId)) return `unknown task ${taskId}`;
	const existing = state.attempts.get(attemptId);
	if (existing === undefined) {
		if (hasLiveAttempt(state, taskId)) return `task ${taskId} already has a live attempt`;
		if (status.kind !== "queued" && status.kind !== "preparing" && status.kind !== "running") {
			return `attempt ${attemptId} must start queued, preparing, or running`;
		}
		return null;
	}
	if (existing.taskId !== taskId) return `attempt ${attemptId} belongs to task ${existing.taskId}`;
	const from = existing.status;
	if (from.kind === "ended") return `attempt ${attemptId} already ended`;
	if (status.kind === "ended") {
		if (status.outcome.kind === "reported" && !state.finalReports.has(attemptId)) {
			return `attempt ${attemptId} ends reported without a final report`;
		}
		return null;
	}
	switch (from.kind) {
		case "queued":
			if (status.kind === "preparing" || status.kind === "running") return null;
			return `attempt ${attemptId} cannot go from queued to ${status.kind}`;
		case "preparing":
			if (status.kind === "running") return null;
			return `attempt ${attemptId} cannot go from preparing to ${status.kind}`;
		case "running":
			if (status.kind === "reported") return null;
			return `attempt ${attemptId} cannot go from running to ${status.kind}`;
		case "reported":
			return `attempt ${attemptId} can only end after reporting`;
	}
}

function validateReport(state: MutableState, attemptId: AttemptId, taskId: TaskId, report: Report): string | null {
	const attempt = state.attempts.get(attemptId);
	if (!attempt) return `unknown attempt ${attemptId}`;
	if (attempt.taskId !== taskId) return `attempt ${attemptId} belongs to task ${attempt.taskId}`;
	if (attempt.status.kind === "ended") return `attempt ${attemptId} already ended`;
	if (report.kind === "progress") {
		if (!report.note.trim()) return "progress note must not be empty";
		return null;
	}
	if (isFinalReport(report)) {
		if (state.finalReports.has(attemptId)) return `attempt ${attemptId} already has a final report`;
	}
	switch (report.kind) {
		case "ready":
			if (!report.summary.trim()) return "ready summary must not be empty";
			if (!report.commit.trim()) return "ready requires a commit";
			if (report.evidence.length === 0) return "ready requires at least one evidence id";
			return null;
		case "blocked":
			if (!report.question.text.trim()) return "blocked question must not be empty";
			return null;
		case "failed":
			if (!report.reason.detail.trim()) return "failed reason must have detail";
			return null;
		case "dropped":
			if (!report.reason.trim()) return "dropped requires a reason";
			return null;
	}
}

function validateVerdict(state: MutableState, attemptId: AttemptId, taskId: TaskId, verdict: Verdict): string | null {
	const attempt = state.attempts.get(attemptId);
	if (!attempt) return `unknown attempt ${attemptId}`;
	if (attempt.taskId !== taskId) return `attempt ${attemptId} belongs to task ${attempt.taskId}`;
	if (attempt.status.kind !== "reported" && attempt.status.kind !== "ended") {
		return `attempt ${attemptId} has no final report`;
	}
	if (state.verdicts.has(attemptId)) return `attempt ${attemptId} already has a verdict`;
	switch (verdict.kind) {
		case "pass":
			if (verdict.evidence.length === 0) return "pass requires at least one evidence id";
			return null;
		case "fail":
			if (!verdict.reason.detail.trim()) return "fail reason must have detail";
			return null;
		case "inconclusive":
			if (verdict.retryAfterMs < 0) return "retryAfterMs must not be negative";
			return null;
	}
}

function applyEntry(state: MutableState, entry: OrcEntry): void {
	switch (entry.kind) {
		case "plan":
			state.plans.set(entry.plan.id, entry.plan);
			for (const task of entry.plan.tasks) state.taskPlan.set(task.id, entry.plan.id);
			return;
		case "task-status":
			state.tasks.set(entry.taskId, entry.status);
			return;
		case "attempt-status":
			state.attempts.set(entry.attemptId, { taskId: entry.taskId, status: entry.status });
			return;
		case "report":
			if (isFinalReport(entry.report)) state.finalReports.set(entry.attemptId, entry.report);
			return;
		case "verdict":
			state.verdicts.set(entry.attemptId, entry.verdict);
			return;
	}
}

function validateEntry(state: MutableState, entry: OrcEntry): string | null {
	switch (entry.kind) {
		case "plan":
			return validatePlan(state, entry.plan);
		case "task-status":
			return validateTaskStatus(state, entry.taskId, entry.status);
		case "attempt-status":
			return validateAttemptStatus(state, entry.attemptId, entry.taskId, entry.status);
		case "report":
			return validateReport(state, entry.attemptId, entry.taskId, entry.report);
		case "verdict":
			return validateVerdict(state, entry.attemptId, entry.taskId, entry.verdict);
	}
}

/**
 * The persisted orchestrator state: one JSONL file, append-only.
 * A single writer is expected; the class holds no locks.
 */
export class OrchestratorStore {
	readonly filePath: string;
	private readonly state: MutableState;
	private sequence: number;

	private constructor(filePath: string, state: MutableState, sequence: number) {
		this.filePath = filePath;
		this.state = state;
		this.sequence = sequence;
	}

	/** Open or create the store at `filePath`, replaying existing entries. */
	static open(filePath: string): OrchestratorStore {
		mkdirSync(dirname(filePath), { recursive: true });
		const state = createMutableState();
		let sequence = 0;
		let content = "";
		try {
			content = readFileSync(filePath, "utf8");
		} catch {
			// A missing file is a fresh store.
		}
		for (const [lineNumber, line] of content.split("\n").entries()) {
			if (line.trim() === "") continue;
			let entry: StoredOrcEntry;
			try {
				entry = JSON.parse(line) as StoredOrcEntry;
			} catch {
				throw new Error(`orchestrator store ${filePath}: invalid JSON on line ${lineNumber + 1}`);
			}
			const reason = validateEntry(state, entry);
			if (reason !== null) {
				throw new Error(`orchestrator store ${filePath}: invalid entry on line ${lineNumber + 1}: ${reason}`);
			}
			applyEntry(state, entry);
			sequence++;
		}
		return new OrchestratorStore(filePath, state, sequence);
	}

	/**
	 * Validate and append one entry. On rejection nothing is written and the
	 * snapshot is unchanged. On success the entry is durable before the call
	 * returns.
	 */
	append(entry: OrcEntry): AppendResult {
		const reason = validateEntry(this.state, entry);
		if (reason !== null) return { kind: "rejected", reason };
		const stored: StoredOrcEntry = { ...entry, timestamp: new Date().toISOString() };
		appendFileSync(this.filePath, `${JSON.stringify(stored)}\n`);
		this.sequence++;
		applyEntry(this.state, entry);
		return { kind: "appended", seq: this.sequence };
	}

	/** Number of entries stored (both replayed and appended). */
	get entryCount(): number {
		return this.sequence;
	}

	/** A point-in-time view of all stored state. */
	snapshot(): OrchestratorSnapshot {
		return {
			plans: Object.fromEntries(this.state.plans),
			tasks: Object.fromEntries(this.state.tasks),
			attempts: Object.fromEntries(
				[...this.state.attempts].map(([id, attempt]) => [id, { taskId: attempt.taskId, status: attempt.status }]),
			),
			finalReports: Object.fromEntries(this.state.finalReports),
			verdicts: Object.fromEntries(this.state.verdicts),
		};
	}
}
