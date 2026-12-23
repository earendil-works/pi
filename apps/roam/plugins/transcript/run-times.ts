// When a run began and ended, from its steps.

import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { entryTime } from "./content.ts";
import type { Step } from "./rows.ts";
import type { StreamingStep } from "./streaming-steps.ts";

/** The entry `step` came from: its call's answer (or its result, when only that is loaded), or its thought's. */
export function entryOf(step: Step): EntryRecord {
	return step.kind === "call" ? step.call.entry : step.entry;
}

/** When the run began: its first step's answer, else the streaming answer's start; none before either. */
export function startOf(steps: readonly Step[], streaming: readonly StreamingStep[]): number | undefined {
	const first = steps[0];
	return first !== undefined ? entryTime(entryOf(first)) : streaming[0]?.at;
}

/** When the run ended: the newest of its steps' times, a call's result's and the streaming answer's included. */
export function endOf(steps: readonly Step[], streaming: readonly StreamingStep[]): number {
	let end = streaming.reduce((newest, step) => Math.max(newest, step.at), 0);
	for (const step of steps) {
		end = Math.max(end, entryTime(entryOf(step)));
		if (step.kind === "call" && step.call.result !== undefined) end = Math.max(end, entryTime(step.call.result));
	}
	return end;
}
