// The deletion bench (`bench/deletion.ts`) in the result format: run quick, it records what counting a call costs
// (calls per second unwrapped, counted under its thing alone, under its thing and workspace, and rotating over 1,000
// things; the time it adds, within its budget of 150 ns; the heap per awaited call, unwrapped, counted on one thing and
// counted rotating over 1,000 things), a held reference's no-op method, a delete with no call beside it, the runs per
// thing of deletes with a call beside each and the entries left, and the entries left after calls over 1,000 things.
// Rates with the default -10 %, times +10 %, bytes per call +8, counts any increase.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { declared, quickRun } from "./quick-run.ts";

describe("the deletion bench", () => {
	it("records its metrics, quick", { timeout: 600_000 }, async () => {
		const result = await quickRun("deletion");
		assert.equal(result.bench, "deletion");
		assert.equal(result.quick, true);
		assert.deepEqual(
			declared(result).map(([name, unit, , budget, cold, n]) => [name, unit, budget, cold, n]),
			[
				["a no-op call, unwrapped", "ops/s", undefined, true, 3],
				["a no-op call counted under its thing alone", "ops/s", undefined, true, 3],
				["a no-op call counted under its thing and workspace", "ops/s", undefined, true, 3],
				["a no-op call counted, rotating over 1,000 things", "ops/s", undefined, true, 3],
				["added per call: thing and workspace counted", "ms", 150 / 1e6, false, 3],
				["added per call: the workspace's entry", "ms", undefined, false, 3],
				["heap allocated per awaited call: unwrapped", "bytes/op", undefined, false, 3],
				["heap allocated per awaited call: counted under its thing and workspace", "bytes/op", undefined, false, 3],
				["heap allocated per awaited call: counted, rotating over 1,000 things", "bytes/op", undefined, false, 3],
				["a no-op method on a server-held reference (counted)", "ops/s", undefined, true, 3],
				["a delete with no call beside it: its removal until its deleted ran", "ms", undefined, true, 4],
				["things deleted, each with a call beside it: deleted runs per thing", "count", undefined, false, 1],
				["things deleted, each with a call beside it: entries left", "count", undefined, false, 1],
				["calls over 1,000 things, all ended: entries left", "count", undefined, false, 1],
			],
		);
		const median = (name: string) => result.metrics.find((metric) => metric.name === name)!.median;
		assert.equal(median("things deleted, each with a call beside it: deleted runs per thing"), 2);
		assert.equal(median("things deleted, each with a call beside it: entries left"), 0);
		assert.equal(median("calls over 1,000 things, all ended: entries left"), 0);
	});
});
