/**
 * Render a plan for the confirmation dialog: numbered tasks, dependency
 * references by number, wrapped titles and write scopes.
 */

import { topologicalOrder } from "./plan.ts";
import type { Plan, TaskId } from "./types.ts";

const DEFAULT_WIDTH = 60;
const INDENT = "    ";

function wrapItems(prefix: string, items: string[], width: number): string[] {
	const lines: string[] = [];
	let current = prefix;
	for (const item of items) {
		const addition = current === prefix ? item : `, ${item}`;
		if (current.length + addition.length <= width) {
			current += addition;
			continue;
		}
		lines.push(current);
		current = INDENT + item;
	}
	if (current !== "") lines.push(current);
	return lines;
}

function wrapWords(text: string, width: number): string[] {
	const words = text.split(/\s+/).filter((word) => word !== "");
	const lines: string[] = [];
	let current = "";
	for (const word of words) {
		if (current === "") {
			current = word;
			continue;
		}
		if (current.length + 1 + word.length <= width) {
			current += ` ${word}`;
			continue;
		}
		lines.push(current);
		current = INDENT + word;
	}
	if (current !== "") lines.push(current);
	return lines;
}

/** Render a plan as numbered tasks with their dependency numbers and write scopes. */
export function formatPlan(plan: Plan, width: number = DEFAULT_WIDTH): string {
	const order = topologicalOrder(plan);
	const numbers = new Map<TaskId, number>(order.map((taskId, index) => [taskId, index + 1]));
	const byId = new Map(plan.tasks.map((task) => [task.id, task]));
	const lines: string[] = [`Plan: ${plan.tasks.length} tasks`, `Base: ${plan.baseCommit.slice(0, 8)}`];

	for (const taskId of order) {
		const task = byId.get(taskId);
		if (task === undefined) continue;
		lines.push("");
		lines.push(...wrapWords(`[${numbers.get(task.id)}] ${task.id} - ${task.title}`, width));
		if (task.dependsOn.length > 0) {
			const deps = task.dependsOn.map((dep) => `[${numbers.get(dep) ?? "?"}] ${dep}`);
			lines.push(...wrapItems(`${INDENT}after: `, deps, width));
		}
		if (task.writeScope.length > 0) {
			lines.push(...wrapItems(`${INDENT}writes: `, task.writeScope, width));
		} else {
			lines.push(`${INDENT}writes: (read-only)`);
		}
	}

	return lines.join("\n");
}

/**
 * A short plan view for a confirmation dialog: one line per task, no write
 * scopes. The full plan is written to disk before the prompt.
 */
export function formatPlanSummary(plan: Plan, width: number = DEFAULT_WIDTH): string {
	const order = topologicalOrder(plan);
	const numbers = new Map<TaskId, number>(order.map((taskId, index) => [taskId, index + 1]));
	const byId = new Map(plan.tasks.map((task) => [task.id, task]));
	const lines: string[] = [`${plan.tasks.length} tasks from ${plan.baseCommit.slice(0, 8)}`];

	for (const taskId of order) {
		const task = byId.get(taskId);
		if (task === undefined) continue;
		const deps =
			task.dependsOn.length > 0 ? ` (after ${task.dependsOn.map((dep) => numbers.get(dep)).join(", ")})` : "";
		lines.push(...wrapWords(`[${numbers.get(task.id)}] ${task.id} - ${task.title}${deps}`, width));
	}

	return lines.join("\n");
}
