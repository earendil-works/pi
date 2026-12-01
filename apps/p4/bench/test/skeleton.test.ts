// The skeleton bench (`bench/skeleton.ts`) in the result format: run quick, it records each phase as a metric (the
// times with their cold first run apart, 10 warm runs), the settled server and its heap after a full GC, each with its
// declared threshold, and each idle worker with the 55 MiB budget, under the names `bench:compare` matches across runs.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SERVER_HEAP_THRESHOLD, SERVER_USS_THRESHOLD } from "../support/memory.ts";
import { declared, quickRun } from "./quick-run.ts";

describe("the skeleton bench", () => {
	it("records its metrics, quick", { timeout: 600_000 }, async () => {
		const result = await quickRun("skeleton");
		assert.equal(result.bench, "skeleton");
		assert.equal(result.quick, true);
		assert.deepEqual(declared(result), [
			["server: launch to ready", "ms", { kind: "relative", share: 0.1 }, undefined, true, 10],
			["apply after the start, no worker (builds)", "ms", { kind: "relative", share: 0.1 }, undefined, true, 10],
			["worker: start to its first object", "ms", { kind: "relative", share: 0.1 }, undefined, true, 10],
			["apply, nothing changed, the workers running", "ms", { kind: "relative", share: 0.1 }, undefined, true, 10],
			["server, settled", "MiB", SERVER_USS_THRESHOLD, undefined, false, 1],
			["server heap after a full GC", "MiB", SERVER_HEAP_THRESHOLD, undefined, false, 1],
			["idle worker, settled (each worker)", "MiB", { kind: "absolute", amount: 0.5 }, 55, false, 11],
		]);
	});
});
