// The benches' result format (`bench/support/result.ts`): each recorder method records its unit, its direction and
// its unit's default threshold; a declared threshold, budget and cold run are kept; memory read in bytes is recorded in
// MiB; `allocated` records the median-ready readings of `allocatedPerCall` in bytes per operation; `runs` gives the
// quick count when `PI_ROAM_BENCH_QUICK=1`; `write` puts every metric with the run's facts into `PI_ROAM_BENCH_JSON`, and nothing
// when it is not set; each metric prints its table line at once; `overBudget` names the metrics whose highest value
// passed their budget (a worker's 55 MiB in a release run, `workerBudget`; none declared from source); a metric with no
// values, a value or option that is not a finite number, and a name and unit recorded twice are refused; `readResult`
// checks a written file the same way (JSON writes `NaN` as `null`) and refuses what is not the format (a root that is
// not an object, load averages that are not three numbers at each end).

import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import { workerBudget } from "../support/memory.ts";
import { type BenchResult, benchResults, failOverBudget, readResult, summary } from "../support/result.ts";

/** The environment the recorder reads, kept around each case. */
const saved = { json: process.env.PI_ROAM_BENCH_JSON, quick: process.env.PI_ROAM_BENCH_QUICK };
let dir: string;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "pi-roam-bench-result-"));
	delete process.env.PI_ROAM_BENCH_JSON;
	delete process.env.PI_ROAM_BENCH_QUICK;
});

afterEach(async () => {
	for (const [name, value] of [
		["PI_ROAM_BENCH_JSON", saved.json],
		["PI_ROAM_BENCH_QUICK", saved.quick],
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
	process.env.PI_ROAM_BENCH_JSON = join(dir, "result.json");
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
			results.nanoseconds("a time per call", [95]);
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
				["a time per call", "ns", "lower", { kind: "relative", share: 0.1 }],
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
		assert.deepEqual([result.metrics[3]!.median, result.metrics[3]!.max], [3, 3]);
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

	it("name those whose highest value passed their budget: a worker's in a release run, none from source", (t) => {
		// The harness bench's release run fails on them (review of the rebase: a 56 MiB worker passed).
		printed(t);
		const mib = (amount: number) => amount * 1024 * 1024;
		const release = benchResults("planted");
		release.memory("worker over", [mib(30), mib(56)], workerBudget("/tmp/pi-roam-release"));
		release.memory("worker at the budget", [mib(55)], workerBudget("/tmp/pi-roam-release"));
		release.memory("an image, no budget", [mib(200)]);
		assert.deepEqual(release.overBudget(), ["worker over: 56 MiB, budget 55 MiB"]);
		const source = benchResults("planted");
		source.memory("worker over", [mib(56)], workerBudget(undefined));
		assert.deepEqual(source.overBudget(), []);
		// The gate fails the release run's process, naming the row; the source run's passes.
		const errors: string[] = [];
		t.mock.method(console, "error", (line: string) => errors.push(line));
		const before = process.exitCode;
		try {
			failOverBudget(source);
			assert.equal(process.exitCode, before);
			failOverBudget(release);
			assert.equal(process.exitCode, 1);
			assert.deepEqual(errors, ["bench: over budget: worker over: 56 MiB, budget 55 MiB"]);
		} finally {
			process.exitCode = before;
		}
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

	it("refuse a value or an option that is not a finite number", () => {
		// A worker read as NaN beside one at 60 MiB: the budget's maximum would become NaN and hide the 60.
		const results = benchResults("planted");
		assert.throws(
			() => results.memory("a worker", [30, 60, Number.NaN]),
			/a worker: a value or option is not a finite/,
		);
		assert.throws(() => results.time("a time", [1], { cold: Number.POSITIVE_INFINITY }), /a time: a value or option/);
		assert.throws(() => results.memory("a server", [1], { budget: Number.NaN }), /a server: a value or option/);
		assert.throws(
			() => results.count("a count", [1], { threshold: { kind: "absolute", amount: Number.NaN } }),
			/a count: a value or option/,
		);
	});

	it("refuse a name and unit recorded twice in a run", (t) => {
		printed(t);
		const results = benchResults("planted");
		results.count("cost", [0]);
		assert.throws(() => results.count("cost", [5]), /cost \(count\) recorded twice/);
		results.time("cost", [5]);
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
	it("takes the quick count when PI_ROAM_BENCH_QUICK=1", () => {
		assert.equal(benchResults("planted").runs(20, 5), 20);
		process.env.PI_ROAM_BENCH_QUICK = "1";
		assert.equal(benchResults("planted").runs(20, 5), 5);
	});

	it("writes the run's facts beside its metrics", async (t) => {
		printed(t);
		process.env.PI_ROAM_BENCH_QUICK = "1";
		const result = await written((results) => results.count("a count", [1]));
		assert.equal(result.format, 1);
		assert.equal(result.bench, "planted");
		assert.equal(result.quick, true);
		assert.equal(result.node, process.versions.node);
		assert.equal(result.load.start.length, 3);
		assert.deepEqual(result.args, process.argv.slice(2));
	});

	it("writes nothing without PI_ROAM_BENCH_JSON", async (t) => {
		printed(t);
		const results = benchResults("planted");
		results.count("a count", [1]);
		await results.write();
		assert.deepEqual(await readdir(dir), []);
	});
});

describe("readResult", () => {
	it("answers a result the recorder wrote", async (t) => {
		printed(t);
		const result = await written((results) => results.time("a time", [1, 2, 3], { cold: 4 }));
		const read = readResult(JSON.stringify(result));
		assert.deepEqual(read, { kind: "valid", result });
	});

	it("refuses a number JSON wrote as null, a name and unit twice, and what is not the format", async (t) => {
		printed(t);
		const result = await written((results) => results.memory("a worker", [30 * 1024 * 1024]));
		const metric = result.metrics[0]!;
		const withNull = JSON.stringify({ ...result, metrics: [{ ...metric, max: Number.NaN }] });
		assert.deepEqual(readResult(withNull), {
			kind: "invalid",
			reason: "a worker: a value, the threshold or an option is not a finite number",
		});
		const twice = JSON.stringify({ ...result, metrics: [metric, metric] });
		assert.deepEqual(readResult(twice), { kind: "invalid", reason: "a worker (MiB) recorded twice" });
		assert.equal(readResult("{").kind, "invalid");
		assert.deepEqual(readResult(JSON.stringify({ format: 2 })), { kind: "invalid", reason: "not the result format" });
		// A root that is not an object, and load averages that are not three numbers at each end.
		for (const text of ["null", "[]", "5", JSON.stringify({ ...result, load: { start: [], end: [] } })]) {
			assert.deepEqual(readResult(text), { kind: "invalid", reason: "not the result format" }, text);
		}
		const unit = JSON.stringify({ ...result, metrics: [{ ...metric, unit: "furlongs" }] });
		assert.deepEqual(readResult(unit), { kind: "invalid", reason: "a worker: unknown unit furlongs" });
	});
});

describe("summary", () => {
	it("takes the upper middle of an even count", () => {
		assert.deepEqual(summary([4, 1, 3, 2]), { median: 3, min: 1, max: 4, n: 4 });
	});
});
