// The harness bench (`bench/harness.ts`) in the result format: run quick, it records each row as a metric (the applies'
// times with their cold first apart, counted publications, heap per apply and per part; the workers' starts, phases
// and peaks, V8's heap against the rest, the images and the processor alone), each with its declared threshold, and the
// memory test's rows (idle, the answer, the burst), which carry the 55 MiB budget in a release run only (a run from
// source, as this one and `bench:compare`, reads its workers near twice a release's).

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

/** A worker row of the quick run's 3 workers. */
const worker = (name: string) => [name, "MiB", MIB, undefined, false, 3];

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
			worker("worker, idle, the harness open, nothing held"),
			worker("worker, idle, the bench plugin, its provider loaded at start"),
			["worker: start to harness resumed", "ms", TIME, undefined, true, 2],
			worker("worker, idle, the bench plugin, its provider loaded on the first request"),
			worker("worker, peak while idle"),
			["a streamed answer, every worker at once (the stub's about 15 s)", "ms", TIME, undefined, false, 1],
			worker("worker, peak in the answer and until settled after it"),
			worker("worker, after the answer"),
			["a burst of 20 turns, every worker at once", "ms", TIME, undefined, false, 1],
			worker("worker, peak in the burst and until settled after it"),
			worker("worker, after the burst"),
			...heapAndNative("after the burst"),
			worker("worker, peak in idle, the answer and the burst"),
			worker("worker, peak while a 3000x2000 PNG is prepared"),
			worker("worker, after the 3000x2000 PNG (settled, or at 40 s)"),
			worker("worker, peak while a 4000x3000 PNG is prepared"),
			worker("worker, after the 4000x3000 PNG (settled, or at 40 s)"),
			worker("worker, peak in repeated 4000x3000 PNGs, 35 s apart"),
			worker("worker, after repeated 4000x3000 PNGs, 35 s apart (settled after the last, or at 40 s)"),
			...heapAndNative("after the images"),
			worker("worker, peak in any phase, the images' included"),
			["a bare Node process with the worker's flags, idle", "MiB", MIB, undefined, false, 5],
			["the same, Durable's image processor made", "MiB", MIB, undefined, false, 5],
		]);
	});
});
