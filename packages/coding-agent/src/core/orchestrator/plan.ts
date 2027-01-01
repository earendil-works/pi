/**
 * Plan validation and scheduling helpers for the orchestrator.
 *
 * A plan is usable only after it passes validation: acyclic dependency graph,
 * disjoint write scopes between tasks that may run in parallel, and sane
 * acceptance criteria and budgets. The scheduler derives initial task
 * statuses and readiness from these helpers.
 */

import type { Plan, TaskId, TaskSpec, TaskStatus } from "./types.ts";

export type PlanIssueKind =
	| "duplicate-task"
	| "unknown-dependency"
	| "cycle"
	| "overlapping-write-scope"
	| "empty-write-scope"
	| "invalid-budget"
	| "invalid-command-check";

/** One validation problem found in a plan. */
export interface PlanIssue {
	kind: PlanIssueKind;
	message: string;
	taskIds: TaskId[];
}

const IMPLEMENT_KINDS = new Set(["implement", "integrate"]);

/** Normalize a repo-relative path for comparison: forward slashes, no trailing slash. */
export function normalizeScopePath(path: string): string {
	return path.replaceAll("\\", "/").replace(/\/+$/, "");
}

/** Whether two scope paths overlap (equal, or one is a directory prefix of the other). */
export function scopePathsOverlap(a: string, b: string): boolean {
	const na = normalizeScopePath(a);
	const nb = normalizeScopePath(b);
	if (na === "" || nb === "") return true;
	return na === nb || na.startsWith(`${nb}/`) || nb.startsWith(`${na}/`);
}

function reachable(plan: Plan, from: TaskId): Set<TaskId> {
	const result = new Set<TaskId>();
	const walk = (taskId: TaskId) => {
		const task = plan.tasks.find((candidate) => candidate.id === taskId);
		if (!task) return;
		for (const dep of task.dependsOn) {
			if (result.has(dep)) continue;
			result.add(dep);
			walk(dep);
		}
	};
	walk(from);
	return result;
}

/** Whether task `from` depends on task `to`, directly or transitively. */
function dependsOn(plan: Plan, from: TaskId, to: TaskId): boolean {
	return reachable(plan, from).has(to);
}

/** Kahn's algorithm: topological order of task ids, assuming no cycle. */
export function topologicalOrder(plan: Plan): TaskId[] {
	const remaining = new Map(plan.tasks.map((task) => [task.id, task.dependsOn.length]));
	const dependents = new Map<TaskId, TaskId[]>(plan.tasks.map((task) => [task.id, []]));
	for (const task of plan.tasks) {
		for (const dep of task.dependsOn) {
			dependents.get(dep)?.push(task.id);
		}
	}
	const ready = plan.tasks.filter((task) => task.dependsOn.length === 0).map((task) => task.id);
	const order: TaskId[] = [];
	while (ready.length > 0) {
		const id = ready.shift();
		if (id === undefined) break;
		order.push(id);
		for (const dependent of dependents.get(id) ?? []) {
			const count = (remaining.get(dependent) ?? 1) - 1;
			remaining.set(dependent, count);
			if (count === 0) ready.push(dependent);
		}
	}
	if (order.length !== plan.tasks.length) {
		throw new RangeError("plan has a cycle; validate it before asking for a topological order");
	}
	return order;
}

/**
 * Validate a plan. Returns every problem found, so callers can show them all
 * at once instead of fixing one at a time.
 */
export function validatePlan(plan: Plan): PlanIssue[] {
	const issues: PlanIssue[] = [];
	const byId = new Map(plan.tasks.map((task) => [task.id, task]));
	const duplicateIds = new Set<TaskId>();

	for (const task of plan.tasks) {
		if (duplicateIds.has(task.id)) {
			issues.push({ kind: "duplicate-task", message: `duplicate task id ${task.id}`, taskIds: [task.id] });
		}
		duplicateIds.add(task.id);
		for (const dep of task.dependsOn) {
			if (!byId.has(dep)) {
				issues.push({
					kind: "unknown-dependency",
					message: `task ${task.id} depends on unknown task ${dep}`,
					taskIds: [task.id, dep],
				});
			}
		}
		if (IMPLEMENT_KINDS.has(task.kind) && task.writeScope.length === 0) {
			issues.push({
				kind: "empty-write-scope",
				message: `task ${task.id} of kind ${task.kind} needs a writeScope`,
				taskIds: [task.id],
			});
		}
		if (task.budget.maxMinutes < 1 || task.budget.maxTurns < 1 || task.budget.maxCostUsd < 0) {
			issues.push({ kind: "invalid-budget", message: `task ${task.id} has an invalid budget`, taskIds: [task.id] });
		}
		for (const check of task.acceptance.commands) {
			if (!check.name.trim() || !check.command.trim() || check.timeoutMs < 1) {
				issues.push({
					kind: "invalid-command-check",
					message: `task ${task.id} has an invalid command check`,
					taskIds: [task.id],
				});
			}
		}
	}

	// Cycle: tasks that never reach zero pending dependencies.
	const pending = new Map(plan.tasks.map((task) => [task.id, task.dependsOn.filter((dep) => byId.has(dep)).length]));
	const noDeps = plan.tasks.filter((task) => pending.get(task.id) === 0).map((task) => task.id);
	const queue = [...noDeps];
	let settled = 0;
	while (queue.length > 0) {
		const id = queue.shift();
		if (id === undefined) break;
		settled++;
		for (const task of plan.tasks) {
			if (!task.dependsOn.includes(id)) continue;
			const count = (pending.get(task.id) ?? 1) - 1;
			pending.set(task.id, count);
			if (count === 0) queue.push(task.id);
		}
	}
	if (settled < plan.tasks.length) {
		const inCycle = plan.tasks.filter((task) => (pending.get(task.id) ?? 0) > 0).map((task) => task.id);
		issues.push({
			kind: "cycle",
			message: `plan has a dependency cycle among: ${inCycle.join(", ")}`,
			taskIds: inCycle,
		});
	}

	// Write scopes: two tasks with overlapping scopes must be ordered by a
	// dependency edge (direct or transitive), otherwise they may run in
	// parallel and write the same files.
	for (const a of plan.tasks) {
		for (const b of plan.tasks) {
			if (a.id >= b.id) continue;
			const overlaps = a.writeScope.some((pa) => b.writeScope.some((pb) => scopePathsOverlap(pa, pb)));
			if (!overlaps) continue;
			if (dependsOn(plan, a.id, b.id) || dependsOn(plan, b.id, a.id)) continue;
			issues.push({
				kind: "overlapping-write-scope",
				message: `tasks ${a.id} and ${b.id} write the same paths but are not ordered by a dependency`,
				taskIds: [a.id, b.id],
			});
			break;
		}
	}

	return issues;
}

/**
 * The initial statuses for a plan's tasks: tasks with no dependencies are
 * ready, the rest are blocked on their dependencies.
 */
export function initialStatuses(plan: Plan): Record<TaskId, TaskStatus> {
	const statuses: Record<TaskId, TaskStatus> = {};
	for (const task of plan.tasks) {
		statuses[task.id] =
			task.dependsOn.length === 0 ? { kind: "ready" } : { kind: "blocked", on: [...task.dependsOn] };
	}
	return statuses;
}

/**
 * Tasks that may be dispatched now: they have no status or are blocked, and
 * every dependency is done.
 */
export function readyTaskIds(plan: Plan, statuses: Partial<Record<TaskId, TaskStatus>>): TaskId[] {
	const ready: TaskId[] = [];
	for (const task of plan.tasks) {
		const status = statuses[task.id];
		if (status !== undefined && status.kind !== "blocked" && status.kind !== "ready") continue;
		const depsDone = task.dependsOn.every((dep) => statuses[dep]?.kind === "done");
		if (!depsDone) continue;
		ready.push(task.id);
	}
	return ready;
}

/** The tasks of a plan, keyed by id. */
export function taskById(plan: Plan): Map<TaskId, TaskSpec> {
	return new Map(plan.tasks.map((task) => [task.id, task]));
}
