// The compare's verdicts (`bench/compare/verdict.ts`), on rounds written by hand: a regression is judged through
// the rounds' pairs, so an outlier round does not hide it and a shift common to both sides cancels; 4 of 4 and 4 of 5
// rounds worse regress, 3 of 5 is inconclusive, 8 of 10 after reruns regress; the threshold reached counts (+10 %
// exactly, an absolute amount exactly), a zero change never; higher-is-better metrics are judged the other way;
// improved and noisy; the paired median of an even count is the mean of the two middle changes, so a metric and its
// mirror (higher is better) get the same verdict; cold rows never decide; a metric only the head has is new, one only
// the base has is gone; a side that ran but left the metric out in some rounds is incomplete (it fails, naming the
// rounds), never a smaller experiment; the budget reads the head's worst value of any round; a unit changed is
// another metric.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { agreeing, compareBench, fails, type Round, type Row, undecided } from "../compare/verdict.ts";
import type { BenchResult, Metric, Threshold, Unit } from "../support/result.ts";

/** A metric with `median` (min and max a tenth around it), declared as the options say. */
function metric(
	median: number,
	options: {
		readonly name?: string;
		readonly unit?: Unit;
		readonly better?: "lower" | "higher";
		readonly threshold?: Threshold;
		readonly cold?: number;
		readonly budget?: number;
		readonly max?: number;
	} = {},
): Metric {
	return {
		name: options.name ?? "an operation",
		unit: options.unit ?? "ms",
		better: options.better ?? "lower",
		median,
		min: median * 0.9,
		max: options.max ?? median * 1.1,
		n: 20,
		...(options.cold === undefined ? {} : { cold: options.cold }),
		threshold: options.threshold ?? { kind: "relative", share: 0.1 },
		...(options.budget === undefined ? {} : { budget: options.budget }),
	};
}

/** A run's result holding `metrics`. */
function result(...metrics: Metric[]): BenchResult {
	return {
		format: 1,
		bench: "planted",
		args: [],
		node: "26",
		machine: "test",
		quick: false,
		startedAt: "2026-11-30T00:00:00.000Z",
		load: { start: [1, 1, 1], end: [1, 1, 1] },
		metrics,
	};
}

/** Rounds of one metric: each pair of base and head medians, declared alike. */
function rounds(pairs: readonly (readonly [number, number])[], options: Parameters<typeof metric>[1] = {}): Round[] {
	return pairs.map(([base, head]) => ({ base: result(metric(base, options)), head: result(metric(head, options)) }));
}

/** The one deciding row of `rows`. */
function deciding(rows: readonly Row[]): Row {
	const found = rows.filter((row) => row.decides);
	assert.equal(found.length, 1);
	return found[0]!;
}

describe("the paired rule", () => {
	it("judges a consistent regression past an outlier round of the base", () => {
		// One loaded base round (300) stretches the base's range over the head's: the pairs still say +12 % four times.
		const row = deciding(
			compareBench(
				"b",
				rounds([
					[100, 112],
					[300, 112],
					[100, 113],
					[101, 112],
					[100, 112],
				]),
			),
		);
		assert.equal(row.verdict.kind, "regressed");
		assert.equal(row.change?.worse, 4);
		assert.ok(fails(row));
	});

	it("cancels a shift common to both sides of a round", () => {
		// Alternating 1x and 1.5x load on both runs of a round, the head 11 % slower in each: regressed, not noise.
		const row = deciding(
			compareBench(
				"b",
				rounds([
					[100, 111],
					[150, 166.5],
					[100, 111],
					[150, 166.5],
					[100, 111],
				]),
			),
		);
		assert.equal(row.verdict.kind, "regressed");
		assert.equal(row.change?.median.toFixed(3), "0.110");
	});

	it("needs 4 of 5, 4 of 4 and 8 of 10 rounds worse", () => {
		assert.deepEqual([agreeing(4), agreeing(5), agreeing(10), agreeing(9)], [4, 4, 8, 8]);
		const five = (worse: number) =>
			deciding(compareBench("b", rounds([0, 1, 2, 3, 4].map((i) => [100, i < worse ? 120 : 90] as const))));
		assert.equal(five(5).verdict.kind, "regressed");
		assert.equal(five(4).verdict.kind, "regressed");
		assert.equal(five(3).verdict.kind, "inconclusive");
		assert.ok(undecided(five(3)));
		assert.ok(!fails(five(3)));
		const four = (worse: number) =>
			deciding(compareBench("b", rounds([0, 1, 2, 3].map((i) => [100, i < worse ? 120 : 90] as const))));
		assert.equal(four(4).verdict.kind, "regressed");
		assert.equal(four(3).verdict.kind, "inconclusive");
		const ten = (worse: number) =>
			deciding(compareBench("b", rounds([...Array(10).keys()].map((i) => [100, i < worse ? 120 : 90] as const))));
		assert.equal(ten(8).verdict.kind, "regressed");
		assert.equal(ten(7).verdict.kind, "inconclusive");
	});

	it("counts a change that reaches the threshold exactly, and never a zero change", () => {
		const exactly = deciding(compareBench("b", rounds([0, 1, 2, 3].map(() => [3, 3.3] as const))));
		assert.equal(exactly.verdict.kind, "regressed");
		const under = deciding(compareBench("b", rounds([0, 1, 2, 3].map(() => [100, 109.9] as const))));
		assert.equal(under.verdict.kind, "unchanged");
		const amount = { kind: "absolute", amount: 0.5 } as const;
		const half = deciding(
			compareBench(
				"b",
				rounds(
					[0, 1, 2, 3].map(() => [30, 30.5] as const),
					{ unit: "MiB", threshold: amount },
				),
			),
		);
		assert.equal(half.verdict.kind, "regressed");
		const counted = { unit: "count", threshold: { kind: "absolute", amount: 0 } } as const;
		const same = deciding(
			compareBench(
				"b",
				rounds(
					[0, 1, 2, 3].map(() => [4, 4] as const),
					counted,
				),
			),
		);
		assert.equal(same.verdict.kind, "unchanged");
		const more = deciding(
			compareBench(
				"b",
				rounds(
					[0, 1, 2, 3].map(() => [4, 5] as const),
					counted,
				),
			),
		);
		assert.equal(more.verdict.kind, "regressed");
	});

	it("judges a higher-is-better metric the other way", () => {
		const options = { unit: "ops/s", better: "higher" } as const;
		const slower = deciding(
			compareBench(
				"b",
				rounds(
					[0, 1, 2, 3].map(() => [1000, 880] as const),
					options,
				),
			),
		);
		assert.equal(slower.verdict.kind, "regressed");
		const faster = deciding(
			compareBench(
				"b",
				rounds(
					[0, 1, 2, 3].map(() => [1000, 1200] as const),
					options,
				),
			),
		);
		assert.equal(faster.verdict.kind, "improved");
	});

	it("calls a change past the threshold the better way improved, or noisy when the rounds disagree", () => {
		const improved = deciding(compareBench("b", rounds([0, 1, 2, 3, 4].map(() => [100, 80] as const))));
		assert.equal(improved.verdict.kind, "improved");
		const noisy = deciding(
			compareBench(
				"b",
				rounds([
					[100, 80],
					[100, 80],
					[100, 80],
					[100, 120],
					[100, 130],
				]),
			),
		);
		assert.equal(noisy.verdict.kind, "noisy");
		assert.ok(!fails(noisy) && !undecided(noisy));
	});

	it("takes the mean of the two middle changes of an even count, the same verdict for a metric and its mirror", () => {
		// Changes +12, +12, +9.5, +9.5 %: the middle is +10.75 % either way, regressed both ways.
		const time = deciding(
			compareBench(
				"b",
				rounds([
					[100, 112],
					[100, 112],
					[100, 109.5],
					[100, 109.5],
				]),
			),
		);
		const rate = deciding(
			compareBench(
				"b",
				rounds(
					[
						[100, 88],
						[100, 88],
						[100, 90.5],
						[100, 90.5],
					],
					{ unit: "ops/s", better: "higher" },
				),
			),
		);
		assert.equal(time.change?.median.toFixed(4), "0.1075");
		assert.equal(rate.change?.median.toFixed(4), "-0.1075");
		assert.deepEqual([time.verdict.kind, rate.verdict.kind], ["regressed", "regressed"]);
	});

	it("divides by a base of zero as no change for zero and an unbounded one else", () => {
		const zero = deciding(
			compareBench(
				"b",
				rounds(
					[0, 1, 2, 3].map(() => [0, 0] as const),
					{ unit: "bytes" },
				),
			),
		);
		assert.equal(zero.verdict.kind, "unchanged");
		const grown = deciding(
			compareBench(
				"b",
				rounds(
					[0, 1, 2, 3].map(() => [0, 10] as const),
					{ unit: "bytes" },
				),
			),
		);
		assert.equal(grown.verdict.kind, "regressed");
	});
});

describe("cold rows", () => {
	it("are judged but never decide", () => {
		// A cold run twice as slow in every round: the cold row says regressed, the compare does not fail on it.
		const rows = compareBench(
			"b",
			[0, 1, 2, 3, 4].map(() => ({
				base: result(metric(100, { cold: 100 })),
				head: result(metric(100, { cold: 200 })),
			})),
		);
		const cold = rows.find((row) => row.metric === "an operation, cold")!;
		assert.equal(cold.decides, false);
		assert.equal(cold.verdict.kind, "regressed");
		assert.ok(!rows.some(fails));
		assert.ok(!rows.some(undecided));
	});
});

describe("metrics on one side only", () => {
	it("are new when only the head measured them, gone when only the base did", () => {
		const rows = compareBench(
			"b",
			[0, 1, 2, 3].map(() => ({
				base: result(metric(100, { name: "old" })),
				head: result(metric(100, { name: "fresh" })),
			})),
		);
		assert.deepEqual(
			rows.map((row) => [row.metric, row.verdict.kind]),
			[
				["fresh", "new"],
				["old", "gone"],
			],
		);
		assert.ok(undecided(rows[1]!));
		assert.ok(!undecided(rows[0]!) && !fails(rows[0]!));
	});

	it("are new when the base side did not run at all", () => {
		const rows = compareBench("b", [{ head: result(metric(100)) }, { head: result(metric(100)) }]);
		assert.equal(deciding(rows).verdict.kind, "new");
	});

	it("take a unit changed as another metric", () => {
		const rows = compareBench(
			"b",
			[0, 1, 2, 3].map(() => ({
				base: result(metric(100, { unit: "ms" })),
				head: result(metric(100, { unit: "bytes" })),
			})),
		);
		assert.deepEqual(
			rows.map((row) => [row.unit, row.verdict.kind]),
			[
				["bytes", "new"],
				["ms", "gone"],
			],
		);
	});
});

describe("incomplete measurements", () => {
	it("fail when a side that ran left the metric out in some rounds, naming them", () => {
		// The head reports a regressed value once and then nothing in three more successful runs: not 1 of 1 worse.
		const once = compareBench("b", [
			{ base: result(metric(100)), head: result(metric(120)) },
			{ base: result(metric(100)), head: result() },
			{ base: result(metric(100)), head: result() },
			{ base: result(metric(100)), head: result() },
		]);
		assert.deepEqual(deciding(once).verdict, { kind: "incomplete", base: [], head: [2, 3, 4] });
		assert.ok(fails(deciding(once)));
		const base = compareBench("b", [
			{ base: result(), head: result(metric(100)) },
			{ base: result(metric(100)), head: result(metric(100)) },
		]);
		assert.deepEqual(deciding(base).verdict, { kind: "incomplete", base: [1], head: [] });
	});

	it("are not incomplete for rounds in which the side did not run", () => {
		const rows = compareBench("b", [
			{ head: result(metric(100)) },
			{ base: result(metric(100)), head: result(metric(100)) },
		]);
		assert.equal(deciding(rows).verdict.kind, "unchanged");
	});
});

describe("budgets", () => {
	it("fail on the head's worst value of any round, whatever the base measured", () => {
		const options = { unit: "MiB", threshold: { kind: "absolute", amount: 0.5 }, budget: 55 } as const;
		const within = compareBench(
			"b",
			[0, 1, 2, 3].map(() => ({
				base: result(metric(54, { ...options, max: 54.9 })),
				head: result(metric(30, { ...options, max: 54.9 })),
			})),
		);
		assert.equal(deciding(within).verdict.kind, "improved");
		const over = compareBench("b", [
			{ base: result(metric(56, { ...options, max: 60 })), head: result(metric(30, { ...options, max: 40 })) },
			{ base: result(metric(56, { ...options, max: 60 })), head: result(metric(30, { ...options, max: 55.1 })) },
		]);
		assert.deepEqual(deciding(over).verdict, { kind: "over budget", budget: 55 });
		assert.ok(fails(deciding(over)));
	});
});
