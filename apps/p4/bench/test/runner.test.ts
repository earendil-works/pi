// The runner bench (`bench/runner.ts`) in the result format: run quick, it records the worker starts (the first apart),
// the rollouts (10, the first apart) and the applies with nothing changed, the settled server and its heap after a full
// GC (each with its declared threshold) and each of the 20 workers (the 55 MiB budget) before and after the rollouts,
// under the names `bench:compare` matches across runs and between p4 and p3 (`--against p3`; the p3 side runs in the
// compares, not here).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SERVER_HEAP_THRESHOLD, SERVER_USS_THRESHOLD } from "../support/memory.ts";
import { declared, quickRun } from "./quick-run.ts";

describe("the runner bench", () => {
	it("records its metrics, quick", { timeout: 600_000 }, async () => {
		const result = await quickRun("runner");
		assert.equal(result.bench, "runner");
		assert.deepEqual(declared(result), [
			["worker: start to its object", "ms", { kind: "relative", share: 0.1 }, undefined, true, 19],
			["server, settled before the rollouts", "MiB", SERVER_USS_THRESHOLD, undefined, false, 1],
			["server heap after a full GC before the rollouts", "MiB", SERVER_HEAP_THRESHOLD, undefined, false, 1],
			["worker, settled before the rollouts (each worker)", "MiB", { kind: "absolute", amount: 0.5 }, 55, false, 20],
			["apply, a worker plugin changed, 20 workers", "ms", { kind: "relative", share: 0.1 }, undefined, true, 9],
			["apply, nothing changed, 20 workers", "ms", { kind: "relative", share: 0.1 }, undefined, false, 10],
			["server, settled after the rollouts", "MiB", SERVER_USS_THRESHOLD, undefined, false, 1],
			["server heap after a full GC after the rollouts", "MiB", SERVER_HEAP_THRESHOLD, undefined, false, 1],
			["worker, settled after the rollouts (each worker)", "MiB", { kind: "absolute", amount: 0.5 }, 55, false, 20],
		]);
	});
});
