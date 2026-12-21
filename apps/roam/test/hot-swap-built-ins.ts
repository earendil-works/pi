// What the built-in plugins' hot-swap lanes share (`test/hot-swap-{together,idle,alone}.test.ts`): the probe's run
// over every built-in facet, and the assertion that prints the whole report.

import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type HotSwapReport, type HotSwapRunOptions, hotSwapRun } from "../src/api/v1/testing/hot-swap/probe.ts";

/** Runs `lane` over every built-in plugin, marked (`alone`: those named), and asserts it kept nothing. */
export async function builtInsCollected(
	lane: HotSwapRunOptions["lane"],
	options: Pick<HotSwapRunOptions, "alone" | "applies"> = {},
): Promise<void> {
	const report = await hotSwapRun({ lane, builtIns: "marked", ...options }, context);
	assertClean(report);
}

/** Asserts `report` clean: nothing retained, no apply failed; the message is the report. */
export function assertClean(report: HotSwapReport): void {
	assert.ok(report.retained.length === 0 && report.applyFailures.length === 0, report.text);
}
