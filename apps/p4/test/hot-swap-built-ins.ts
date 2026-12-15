// What the built-in plugins' hot-swap lanes share (`test/hot-swap-{together,idle,alone}.test.ts`): the facets left
// unmarked, the probe's run with them, and the assertion that prints the whole report.

import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { type HotSwapReport, type HotSwapRunOptions, hotSwapRun } from "../src/api/v1/testing/hot-swap/probe.ts";

/** Built-in facets the probe leaves unmarked, each with why. */
const UNMARKED = {
	// Its reload fails in staging: `self.list("mine", …)` over the sign-ins store's named query is refused there
	// ("reads a named query"), though the start loads it (ERNDL-1854).
	"sign-in/server": "a reload of it fails (ERNDL-1854)",
};

/** Runs `lane` over every built-in plugin, marked (`alone`: those named), and asserts it kept nothing. */
export async function builtInsCollected(
	lane: HotSwapRunOptions["lane"],
	options: Pick<HotSwapRunOptions, "alone" | "applies"> = {},
): Promise<void> {
	const report = await hotSwapRun({ lane, builtIns: "marked", unmarked: UNMARKED, ...options }, context);
	assertClean(report);
}

/** Asserts `report` clean: nothing retained, every generation adopted, no apply failed; the message is the report. */
export function assertClean(report: HotSwapReport): void {
	assert.ok(
		report.retained.length === 0 && report.notAdopted.length === 0 && report.applyFailures.length === 0,
		report.text,
	);
}
