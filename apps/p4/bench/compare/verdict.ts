// The verdicts of `bench:compare` (ERNDL-1288, D36): a bench's rounds, each a run of the base and a run of the head
// side by side in time, compared metric by metric through the pairs. Per round the change of a metric is the head's
// median against the base's (a ratio for a relative threshold, a difference for an absolute one), so a load that hits
// both runs of a round cancels out. A metric regressed when the median of its paired changes reaches its threshold the
// worse way and the rounds agree: at most one round in five not worse. Past the threshold without that agreement it is
// inconclusive (the compare reruns the bench, then says so). A cold row (one sample per round) is judged alike but
// never decides. A head value over its budget fails whatever the base measured.

import { type BenchResult, type Metric, summary, type Threshold, type Unit } from "../support/result.ts";

/** One round of a bench: the base's run and the head's; either is missing when it failed or did not run. */
export type Round = { readonly base?: BenchResult; readonly head?: BenchResult };

/** What a metric's comparison found. */
export type Verdict =
	| { readonly kind: "regressed" }
	| { readonly kind: "improved" }
	| { readonly kind: "unchanged" }
	/** Past the threshold the worse way, the rounds not agreeing. */
	| { readonly kind: "inconclusive" }
	/** Past the threshold the better way, the rounds not agreeing. */
	| { readonly kind: "noisy" }
	| { readonly kind: "over budget"; readonly budget: number }
	/** Only the head measured it. */
	| { readonly kind: "new" }
	/** Only the base measured it. */
	| { readonly kind: "gone" };

/** One side's value of a metric over the rounds: the median of the round medians and their range. */
export type Spread = { readonly median: number; readonly min: number; readonly max: number; readonly rounds: number };

/**
 * The paired change of a metric: the median over the rounds of the head's move against the base (a share for a
 * relative threshold, an amount for an absolute one), and how many of the pairs were worse and how many better.
 */
export type Change = {
	readonly kind: Threshold["kind"];
	readonly median: number;
	readonly worse: number;
	readonly better: number;
	readonly pairs: number;
};

/** One line of the comparison; a cold row does not decide the compare. */
export type Row = {
	readonly bench: string;
	readonly metric: string;
	readonly unit: Unit;
	readonly decides: boolean;
	readonly base?: Spread;
	readonly head?: Spread;
	readonly change?: Change;
	readonly verdict: Verdict;
};

/** Every metric of `bench` compared over its `rounds`, in the order the head (else the base) records them. */
export function compareBench(bench: string, rounds: readonly Round[]): Row[] {
	const indexed = rounds.map((round) => ({ base: indexOf(round.base), head: indexOf(round.head) }));
	const declared = new Map<string, Metric>();
	for (const side of ["head", "base"] as const) {
		for (const round of indexed) {
			for (const [key, metric] of round[side]) if (!declared.has(key)) declared.set(key, metric);
		}
	}
	return [...declared].flatMap(([key, metric]) =>
		compareMetric(
			bench,
			metric,
			indexed.map((round) => ({ base: round.base.get(key), head: round.head.get(key) })),
		),
	);
}

/** Whether `row` fails the compare: a deciding row regressed or over its budget. */
export function fails(row: Row): boolean {
	return row.decides && (row.verdict.kind === "regressed" || row.verdict.kind === "over budget");
}

/** Whether `row` leaves the compare undecided: a deciding row inconclusive, or gone from the head. */
export function undecided(row: Row): boolean {
	return row.decides && (row.verdict.kind === "inconclusive" || row.verdict.kind === "gone");
}

/** How many of `pairs` rounds must be worse for a regression: all but one in five (4 of 4, 4 of 5, 8 of 10). */
export function agreeing(pairs: number): number {
	return pairs - Math.floor(pairs / 5);
}

/** A run's metrics by key: name and unit (a unit changed is another metric, whose values do not compare). */
function indexOf(result: BenchResult | undefined): Map<string, Metric> {
	return new Map((result?.metrics ?? []).map((metric) => [`${metric.name}\u0000${metric.unit}`, metric]));
}

/** The rows of one metric, as `declared` declares it: its own, and its cold run's when either side has one. */
function compareMetric(
	bench: string,
	declared: Metric,
	rounds: readonly { readonly base: Metric | undefined; readonly head: Metric | undefined }[],
): Row[] {
	const heads = rounds.flatMap((round) => round.head ?? []);
	const worst = heads.length === 0 ? undefined : Math.max(...heads.map((metric) => metric.max));
	const medians = rounds.map((round) => ({ base: round.base?.median, head: round.head?.median }));
	const rows = [row(bench, declared.name, declared, medians, true, worst)];
	const colds = rounds.map((round) => ({ base: round.base?.cold, head: round.head?.cold }));
	if (colds.some((cold) => cold.base !== undefined || cold.head !== undefined)) {
		rows.push(row(bench, `${declared.name}, cold`, declared, colds, false, undefined));
	}
	return rows;
}

/** One row over the rounds' `values`; `worst` is the head's highest value in any round, which its budget reads. */
function row(
	bench: string,
	metric: string,
	declared: Metric,
	values: readonly { readonly base: number | undefined; readonly head: number | undefined }[],
	decides: boolean,
	worst: number | undefined,
): Row {
	const bases = values.flatMap((value) => value.base ?? []);
	const heads = values.flatMap((value) => value.head ?? []);
	const shown = {
		bench,
		metric,
		unit: declared.unit,
		decides,
		...(bases.length === 0 ? {} : { base: spread(bases) }),
		...(heads.length === 0 ? {} : { head: spread(heads) }),
	};
	if (decides && declared.budget !== undefined && worst !== undefined && worst > declared.budget) {
		return { ...shown, verdict: { kind: "over budget", budget: declared.budget } };
	}
	if (heads.length === 0) return { ...shown, verdict: { kind: "gone" } };
	const pairs = values.flatMap(({ base, head }) => (base === undefined || head === undefined ? [] : [{ base, head }]));
	if (pairs.length === 0) return { ...shown, verdict: { kind: "new" } };
	const change = paired(pairs, declared);
	return { ...shown, change, verdict: judge(change, declared) };
}

/** The paired change of `pairs` under `declared`'s threshold kind and direction. */
function paired(pairs: readonly { readonly base: number; readonly head: number }[], declared: Metric): Change {
	const moves = pairs.map(({ base, head }) => {
		if (declared.threshold.kind === "absolute") return head - base;
		if (base === 0) return head === 0 ? 0 : Math.sign(head) * Number.POSITIVE_INFINITY;
		return head / base - 1;
	});
	const sign = declared.better === "lower" ? 1 : -1;
	return {
		kind: declared.threshold.kind,
		median: summary(moves).median,
		worse: moves.filter((move) => sign * move > 0).length,
		better: moves.filter((move) => sign * move < 0).length,
		pairs: moves.length,
	};
}

/**
 * How far below its threshold a change may fall and still reach it: the float error of a ratio or a difference
 * (3.3 / 3 - 1 is 0.09999999999999987), so +10 % exactly counts.
 */
const REACH_TOLERANCE = 1e-9;

/** The verdict of a paired `change` under `declared`'s threshold and direction. */
function judge(change: Change, declared: Metric): Verdict {
	const limit = declared.threshold.kind === "relative" ? declared.threshold.share : declared.threshold.amount;
	const worse = declared.better === "lower" ? change.median : -change.median;
	// A change counts once it is above zero and reaches the threshold: a zero change never.
	const reaches = (by: number) => by > 0 && by >= limit - REACH_TOLERANCE;
	if (reaches(worse)) {
		return change.worse >= agreeing(change.pairs) ? { kind: "regressed" } : { kind: "inconclusive" };
	}
	if (reaches(-worse)) {
		return change.better >= agreeing(change.pairs) ? { kind: "improved" } : { kind: "noisy" };
	}
	return { kind: "unchanged" };
}

/** The median of `values` and their range. */
function spread(values: readonly number[]): Spread {
	const { median, min, max, n } = summary(values);
	return { median, min, max, rounds: n };
}
