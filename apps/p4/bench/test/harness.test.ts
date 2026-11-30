// The harness bench (`bench/harness.ts`) in the result format: run quick, it records each row as a metric (the applies'
// times with their cold first apart, counted publications, heap per apply and per part; the workers' starts, phases
// and peaks, V8's heap against the rest, an image and the processor alone), each with its declared threshold, and the
// memory test's rows (idle, the answer, the burst) with the 55 MiB budget (`bench:compare` fails a head over it; a
// quick run from source reads its workers far above a release's, so it checks the declaration, not the values).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Threshold } from "../support/result.ts";
import { declared, quickRun } from "./quick-run.ts";

const TIME: Threshold = { kind: "relative", share: 0.1 };
const MIB: Threshold = { kind: "absolute", amount: 0.5 };

/** The applies' rows of one side. */
const applies = (side: string) => [
	[`${side}: a grant change of 1 of 10 kinds, applied`, "ms", TIME, undefined, true, 99],
	[`${side}: publications per apply`, "count", { kind: "absolute", amount: 0 }, undefined, false, 1],
	[`${side}: heap after GC, growth per apply`, "bytes/op", { kind: "absolute", amount: 8 }, undefined, false, 1],
	[`${side}: heap one installed part keeps`, "bytes", TIME, undefined, false, 1],
];

/** A worker row of the quick run's 3 workers, with the budget or without. */
const worker = (name: string, budget?: number) => [name, "MiB", MIB, budget, false, 3];

/** What V8 holds against the rest of each worker's USS, read `when`. */
const heapAndNative = (when: string) =>
	[
		"V8 heap, resident",
		"V8 heap, live",
		"V8's own malloc",
		"external",
		"USS in glibc's arena",
		"USS anonymous",
		"USS file-backed",
		"native (USS less V8's resident heap)",
	].map((row) => worker(`worker, ${when}: ${row}`));

describe("the harness bench", () => {
	it("records its metrics, quick", { timeout: 600_000 }, async () => {
		const result = await quickRun("harness");
		assert.equal(result.bench, "harness");
		assert.equal(result.quick, true);
		assert.deepEqual(declared(result), [
			...applies("p4"),
			...applies("p3"),
			worker("worker, idle, the harness open, nothing held", 55),
			worker("worker, idle, the bench plugin, its provider loaded at start", 55),
			["worker: start to harness resumed", "ms", TIME, undefined, true, 2],
			worker("worker, idle, the bench plugin, its provider loaded on the first request", 55),
			worker("worker, peak while idle", 55),
			["a streamed answer, 3 workers at once (the stub's about 15 s)", "ms", TIME, undefined, false, 1],
			worker("worker, peak in the answer and until settled after it", 55),
			worker("worker, after the answer", 55),
			["a burst of 20 turns, 3 workers at once", "ms", TIME, undefined, false, 1],
			worker("worker, peak in the burst and until settled after it", 55),
			worker("worker, after the burst", 55),
			...heapAndNative("after the burst"),
			worker("worker, peak in idle, the answer and the burst", 55),
			worker("worker, peak while the image is prepared (Photon's thread starting)"),
			worker("worker, while Photon's thread lives (settled, or at 25 s)"),
			worker("worker, after Photon's thread exited"),
			...heapAndNative("after Photon's thread exited"),
			worker("worker, peak in any phase, the image's included"),
			["a bare Node process with the worker's flags, idle", "MiB", MIB, undefined, false, 5],
			["the same, Durable's image processor made", "MiB", MIB, undefined, false, 5],
		]);
	});
});
