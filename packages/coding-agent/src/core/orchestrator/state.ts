/**
 * Open the state for one plan.
 *
 * One state file holds one plan. When a new plan differs from the stored one
 * (same id with different tasks, or a different id), the old state is renamed
 * and a fresh file starts, instead of mixing task ids from two plans.
 */

import { renameSync } from "node:fs";
import { join } from "node:path";
import { OrchestratorStore } from "./store.ts";
import type { Plan } from "./types.ts";

export interface PlanState {
	store: OrchestratorStore;
	/** Set when an older plan's state was moved aside. */
	archivedPath?: string;
}

function samePlan(left: Plan, right: Plan): boolean {
	return JSON.stringify(left) === JSON.stringify(right);
}

/** Open the store for `plan`, archiving a previous plan's state when needed. */
export function openPlanState(stateDir: string, plan: Plan): PlanState {
	const statePath = join(stateDir, "state.jsonl");
	let store = OrchestratorStore.open(statePath);
	const snapshot = store.snapshot();
	const storedPlan = snapshot.plans[plan.id];
	const hasPlan = Object.keys(snapshot.plans).length > 0;

	if (!hasPlan || (storedPlan !== undefined && samePlan(storedPlan, plan))) {
		return { store };
	}

	const stamp = new Date().toISOString().replaceAll(":", "-");
	const archivedPath = join(stateDir, `state-${stamp}.jsonl`);
	renameSync(statePath, archivedPath);
	store = OrchestratorStore.open(statePath);
	return { store, archivedPath };
}
