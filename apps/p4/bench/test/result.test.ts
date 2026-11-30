// The benches' result format (`bench/support/result.ts`): each recorder method records its unit, its direction and
// its unit's default threshold; a declared threshold, budget and cold run are kept; memory read in bytes is recorded in
// MiB; `allocated` records the median-ready readings of `allocatedPerCall` in bytes per operation; `runs` gives the
// quick count when `P4_BENCH_QUICK=1`; `write` puts every metric with the run's facts into `P4_BENCH_JSON`, and nothing
// when it is not set; each metric prints its table line at once; a metric with no values is refused.

import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import { type BenchResult, benchResults, summary } from "../support/result.ts";

/** The environment the recorder reads, kept around each case. */
const saved = { json: process.env.P4_BENCH_JSON, quick: process.env.P4_BENCH_QUICK };
let dir: string;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "p4-bench-result-"));
	delete process.env.P4_BENCH_JSON;
	delete process.env.P4_BENCH_QUICK;
});

afterEach(async () => {
	for (const [name, value] of [
		["P4_BENCH_JSON", saved.json],
		["P4_BENCH_QUICK", saved.quick],
	] as const) {
		if (value === undefined) delete process.env[name];
		else process.env[name] = value;
	}
	await rm(dir, { recursive: true, force: true });
});

/** The lines the recorder printed in the case `t`. */
function printed(t: TestContext): string[] {
	const lines: string[] = [];
	t.mock.method(console, "log", (line: string) => lines.push(line));
	return lines;
}

/** Records with `record`, writes, and answers what the JSON holds. */
async function written(record: (results: ReturnType<typeof benchResults>) => void): Promise<BenchResult> {
	process.env.P4_BENCH_JSON = join(dir, "result.json");
	const results = benchResults("planted");
	record(results);
	await results.write();
	return JSON.parse(await readFile(join(dir, "result.json"), "utf8")) as BenchResult;
}

describe("metrics", () => {
	it("carry their unit, direction and default threshold", async (t) => {
		printed(t);
		const result = await written((results) => {
			results.time("a time", [3, 1, 2]);
			results.opsPerSecond("a rate", [1000]);
			results.memory("a memory", [1024 * 1024, 3 * 1024 * 1024]);
			results.size("a size", [10]);
			results.perOperation("a growth", [16]);
			results.count("a count", [4]);
		});
		assert.deepEqual(
			result.metrics.map((metric) => [metric.name, metric.unit, metric.better, metric.threshold]),
			[
				["a time", "ms", "lower", { kind: "relative", share: 0.1 }],
				["a rate", "ops/s", "higher", { kind: "relative", share: 0.1 }],
				["a memory", "MiB", "lower", { kind: "absolute", amount: 0.5 }],
				["a size", "bytes", "lower", { kind: "relative", share: 0.1 }],
				["a growth", "bytes/op", "lower", { kind: "absolute", amount: 8 }],
				["a count", "count", "lower", { kind: "absolute", amount: 0 }],
			],
		);
		assert.deepEqual(
			[result.metrics[0]!.median, result.metrics[0]!.min, result.metrics[0]!.max, result.metrics[0]!.n],
			[2, 1, 3, 3],
		);
		assert.deepEqual([result.metrics[2]!.median, result.metrics[2]!.max], [3, 3]);
	});

	it("keep a declared threshold, budget and cold run", async (t) => {
		printed(t);
		const result = await written((results) =>
			results.memory("a worker", [30 * 1024 * 1024], {
				threshold: { kind: "absolute", amount: 2 },
				budget: 55,
			}),
		);
		assert.deepEqual(result.metrics[0]!.threshold, { kind: "absolute", amount: 2 });
		assert.equal(result.metrics[0]!.budget, 55);
		const timed = await written((results) => results.time("a time", [5], { cold: 9 }));
		assert.equal(timed.metrics[0]!.cold, 9);
		assert.equal(result.metrics[0]!.cold, undefined);
	});

	it("record what a call allocates in bytes per operation", async (t) => {
		printed(t);
		const kept: object[] = [];
		const result = await written((results) =>
			results.allocated("a call", () => void kept.splice(0, 1, { at: kept.length }), 20_000),
		);
		const allocated = result.metrics[0]!;
		assert.deepEqual([allocated.unit, allocated.n], ["bytes/op", 5]);
		assert.ok(allocated.median > 8, `${allocated.median} bytes per call`);
	});

	it("refuse a metric with no values", () => {
		assert.throws(() => benchResults("planted").time("nothing", []), /nothing: no values/);
	});

	it("print their table line at once", (t) => {
		const lines = printed(t);
		const results = benchResults("planted");
		results.time("server: launch to ready", [339, 336, 518], { cold: 341 });
		results.memory("server, settled", [129 * 1024 * 1024]);
		assert.deepEqual(lines, [
			`${"server: launch to ready".padEnd(64)}median 339 ms (min 336, max 518, n 3), cold 341 ms`,
			`${"server, settled".padEnd(64)}129 MiB`,
		]);
	});
});

describe("a run", () => {
	it("takes the quick count when P4_BENCH_QUICK=1", () => {
		assert.equal(benchResults("planted").runs(20, 5), 20);
		process.env.P4_BENCH_QUICK = "1";
		assert.equal(benchResults("planted").runs(20, 5), 5);
	});

	it("writes the run's facts beside its metrics", async (t) => {
		printed(t);
		process.env.P4_BENCH_QUICK = "1";
		const result = await written((results) => results.count("a count", [1]));
		assert.equal(result.format, 1);
		assert.equal(result.bench, "planted");
		assert.equal(result.quick, true);
		assert.equal(result.node, process.versions.node);
		assert.equal(result.load.start.length, 3);
		assert.deepEqual(result.args, process.argv.slice(2));
	});

	it("writes nothing without P4_BENCH_JSON", async (t) => {
		printed(t);
		const results = benchResults("planted");
		results.count("a count", [1]);
		await results.write();
		assert.deepEqual(await readdir(dir), []);
	});
});

describe("summary", () => {
	it("takes the upper middle of an even count", () => {
		assert.deepEqual(summary([4, 1, 3, 2]), { median: 3, min: 1, max: 4, n: 4 });
	});
});
