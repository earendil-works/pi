// The benches' common result format (ERNDL-1288): a bench records each number it measures as a metric (its name,
// unit, which way is better, median, min, max, n, the cold first run apart, the threshold a change must reach to count,
// an optional budget), which prints as a line of its table at once; at its end `write` puts every metric as JSON into
// the file `PI_ROAM_BENCH_JSON` names (`bench:compare` sets it; a person may too). `PI_ROAM_BENCH_QUICK=1` asks for fewer runs:
// about 10 samples per metric (with 3 to 5, a run's median moved by 20 % on the same code). Every value and option is a
// finite number and a metric's name and unit are unique in a run: a bench breaking that fails, naming the metric, and
// `readResult` checks the same of a file a bench wrote.
//
//   const results = benchResults("skeleton");
//   const RUNS = results.runs(20, 10);
//   results.time("server: launch to ready", warm, { cold });
//   results.memory("idle worker, settled (each worker)", bytes, { budget: WORKER_BUDGET_MIB });
//   await results.write();

import { writeFile } from "node:fs/promises";
import { hostname, loadavg } from "node:os";
import { allocatedPerCall } from "./memory.ts";

/** What a metric counts in. */
export type Unit = (typeof UNITS)[number];

/** Every unit a metric may count in. */
const UNITS = ["ms", "ns", "ops/s", "MiB", "bytes", "bytes/op", "count"] as const;

/** Which way a metric gets better. */
export type Better = "lower" | "higher";

/**
 * How far a metric may move the worse way before `bench:compare` counts the move: a share of the base's value or an
 * amount in the metric's unit. A move counts once it is above zero and reaches the threshold (+10 % exactly counts; an
 * amount of 0 counts any increase).
 */
export type Threshold =
	| { readonly kind: "relative"; readonly share: number }
	| { readonly kind: "absolute"; readonly amount: number };

/** One metric of one run of a bench, as the JSON holds it. */
export type Metric = {
	readonly name: string;
	readonly unit: Unit;
	readonly better: Better;
	readonly median: number;
	readonly min: number;
	readonly max: number;
	readonly n: number;
	/** The first (cold) run, measured apart from the others. */
	readonly cold?: number;
	readonly threshold: Threshold;
	/** A ceiling no value of the head may pass, whatever the base measured (a worker's 55 MiB, `performance.md`). */
	readonly budget?: number;
};

/** What one run of a bench writes: what ran where and when, and its metrics. */
export type BenchResult = {
	readonly format: 1;
	readonly bench: string;
	/** The bench's own arguments (`--release <dir>`, `--soak`). */
	readonly args: readonly string[];
	readonly node: string;
	readonly machine: string;
	readonly quick: boolean;
	readonly startedAt: string;
	/** The machine's load averages (1, 5 and 15 minutes) at the run's start and end. */
	readonly load: { readonly start: readonly number[]; readonly end: readonly number[] };
	readonly metrics: readonly Metric[];
};

/** A metric's options, in the unit it is recorded in: its threshold (else its unit's default), a budget, the cold run. */
export type MetricOptions = {
	readonly threshold?: Threshold;
	readonly budget?: number;
	readonly cold?: number;
};

/** A bench's recorder: each metric recorded is printed at once and kept for `write`. */
export type BenchResults = {
	/** How many runs to measure: `full`, or `quick` in a quick run. */
	runs(full: number, quick: number): number;
	/** Times in milliseconds; lower is better. */
	time(name: string, samples: readonly number[], options?: MetricOptions): void;
	/** Times per call in nanoseconds (what a wrapper adds to a call); lower is better. */
	nanoseconds(name: string, samples: readonly number[], options?: MetricOptions): void;
	/** Operations per second; higher is better. */
	opsPerSecond(name: string, samples: readonly number[], options?: MetricOptions): void;
	/** Memory read in bytes (as `memory.ts` reads it), recorded in MiB; lower is better. */
	memory(name: string, bytes: readonly number[], options?: MetricOptions): void;
	/** Sizes in bytes (files, bytes on the wire); lower is better. */
	size(name: string, samples: readonly number[], options?: MetricOptions): void;
	/** Bytes per operation (heap growth per apply); lower is better. */
	perOperation(name: string, samples: readonly number[], options?: MetricOptions): void;
	/** The JS heap's bytes allocated per call of `fn` over `calls` calls (`allocatedPerCall`); lower is better. */
	allocated(name: string, fn: () => void, calls: number, options?: MetricOptions): void;
	/** Counted work (reads, runs per action); lower is better. */
	count(name: string, samples: readonly number[], options?: MetricOptions): void;
	/** Writes every metric recorded to the file `PI_ROAM_BENCH_JSON` names; nothing when it is not set. */
	write(): Promise<void>;
	/**
	 * The metrics recorded so far whose highest value passed their budget, each as `<name>: <max> <unit>, budget
	 * <budget> <unit>`; none when every budget held (a value equal to its budget holds it).
	 */
	overBudget(): readonly string[];
};

/**
 * The thresholds of a metric that declares none: the issue's time +10 %, throughput -10 % and memory +0.5 MiB (a
 * worker's); sizes +10 % like times; 8 bytes per operation (a call allocating nothing reads a few); counted work any
 * increase (it is deterministic).
 */
const DEFAULT_THRESHOLDS: Record<Unit, Threshold> = {
	ms: { kind: "relative", share: 0.1 },
	ns: { kind: "relative", share: 0.1 },
	"ops/s": { kind: "relative", share: 0.1 },
	MiB: { kind: "absolute", amount: 0.5 },
	bytes: { kind: "relative", share: 0.1 },
	"bytes/op": { kind: "absolute", amount: 8 },
	count: { kind: "absolute", amount: 0 },
};

/** How many readings `allocated` takes in a full run and in a quick one. */
const ALLOCATION_READINGS = { full: 5, quick: 3 };

/** Where a metric's value starts in its table line. */
const NAME_WIDTH = 64;

/** The recorder of the bench `bench`, started now. */
export function benchResults(bench: string): BenchResults {
	const quick = process.env.PI_ROAM_BENCH_QUICK === "1";
	const startedAt = new Date().toISOString();
	const start = loadavg();
	const metrics: Metric[] = [];
	const runs = (full: number, few: number) => (quick ? few : full);
	const keys = new Set<string>();
	const record = (name: string, unit: Unit, better: Better, values: readonly number[], options: MetricOptions) => {
		if (values.length === 0) throw new Error(`bench: ${name}: no values`);
		const numbers = [...values, options.cold, options.budget, thresholdValue(options.threshold)];
		if (!numbers.every((value) => value === undefined || Number.isFinite(value))) {
			throw new Error(`bench: ${name}: a value or option is not a finite number`);
		}
		const key = `${name}\u0000${unit}`;
		if (keys.has(key)) throw new Error(`bench: ${name} (${unit}) recorded twice`);
		keys.add(key);
		const metric: Metric = {
			name,
			unit,
			better,
			...summary(values),
			...(options.cold === undefined ? {} : { cold: options.cold }),
			threshold: options.threshold ?? DEFAULT_THRESHOLDS[unit],
			...(options.budget === undefined ? {} : { budget: options.budget }),
		};
		metrics.push(metric);
		console.log(`${name.padEnd(NAME_WIDTH)}${formatMetric(metric)}`);
	};
	return {
		runs,
		time: (name, samples, options = {}) => record(name, "ms", "lower", samples, options),
		nanoseconds: (name, samples, options = {}) => record(name, "ns", "lower", samples, options),
		opsPerSecond: (name, samples, options = {}) => record(name, "ops/s", "higher", samples, options),
		memory: (name, bytes, options = {}) => record(name, "MiB", "lower", bytes.map(toMib), options),
		size: (name, samples, options = {}) => record(name, "bytes", "lower", samples, options),
		perOperation: (name, samples, options = {}) => record(name, "bytes/op", "lower", samples, options),
		allocated: (name, fn, calls, options = {}) => {
			const readings = runs(ALLOCATION_READINGS.full, ALLOCATION_READINGS.quick);
			const values = Array.from({ length: readings }, () => allocatedPerCall(fn, calls));
			record(name, "bytes/op", "lower", values, options);
		},
		count: (name, samples, options = {}) => record(name, "count", "lower", samples, options),
		overBudget: () =>
			metrics
				.filter((metric) => metric.budget !== undefined && metric.max > metric.budget)
				.map(({ name, unit, better, max, threshold, budget }) => {
					const highest: Metric = { name, unit, better, median: max, min: max, max, n: 1, threshold, budget };
					return `${name}: ${formatMetric(highest)}`;
				}),
		write: async () => {
			const path = process.env.PI_ROAM_BENCH_JSON;
			if (path === undefined) return;
			const result: BenchResult = {
				format: 1,
				bench,
				args: process.argv.slice(2),
				node: process.versions.node,
				machine: hostname(),
				quick,
				startedAt,
				load: { start, end: loadavg() },
				metrics,
			};
			await writeFile(path, `${JSON.stringify(result, null, "\t")}\n`);
		},
	};
}

/**
 * Fails the process (exit code 1) when a metric of `results` passed its budget, naming each on stderr: a bench's
 * gate, called after `write`, so the JSON stays for a look. A release run of the harness bench calls it.
 */
export function failOverBudget(results: BenchResults): void {
	const over = results.overBudget();
	if (over.length === 0) return;
	console.error(`bench: over budget: ${over.join("; ")}`);
	process.exitCode = 1;
}

/** What reading a bench's result file found: the result, or why it is not one. */
export type ReadResult =
	| { readonly kind: "valid"; readonly result: BenchResult }
	| { readonly kind: "invalid"; readonly reason: string };

/**
 * The result a bench wrote, as `text`, checked at the file boundary (another process wrote it): an object in the
 * format, its three load averages at start and end, every number finite (JSON writes `NaN` as `null`), every metric's
 * name and unit unique.
 */
export function readResult(text: string): ReadResult {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch (error) {
		return { kind: "invalid", reason: `not JSON: ${(error as Error).message}` };
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
		return { kind: "invalid", reason: "not the result format" };
	}
	const result = parsed as Partial<BenchResult>;
	if (result.format !== 1 || !Array.isArray(result.metrics) || !isLoad(result.load)) {
		return { kind: "invalid", reason: "not the result format" };
	}
	const keys = new Set<string>();
	for (const metric of result.metrics as unknown[]) {
		const problem = metricProblem(metric);
		if (problem !== undefined) return { kind: "invalid", reason: problem };
		const { name, unit } = metric as Metric;
		const key = `${name}\u0000${unit}`;
		if (keys.has(key)) return { kind: "invalid", reason: `${name} (${unit}) recorded twice` };
		keys.add(key);
	}
	return { kind: "valid", result: result as BenchResult };
}

/** Why `value`, read from a file, is not a metric; `undefined` when it is one. */
function metricProblem(value: unknown): string | undefined {
	const metric = value as Partial<Record<keyof Metric, unknown>>;
	if (typeof metric !== "object" || metric === null || typeof metric.name !== "string") return "a metric has no name";
	const name = metric.name;
	if (!UNITS.includes(metric.unit as Unit)) return `${name}: unknown unit ${String(metric.unit)}`;
	if (metric.better !== "lower" && metric.better !== "higher") return `${name}: unknown direction`;
	const threshold = metric.threshold as Partial<{ kind: string; share: unknown; amount: unknown }> | undefined;
	const limit =
		threshold?.kind === "relative" ? threshold.share : threshold?.kind === "absolute" ? threshold.amount : undefined;
	const numbers = [metric.median, metric.min, metric.max, metric.n, limit];
	const optional = [metric.cold, metric.budget].filter((number) => number !== undefined);
	if (![...numbers, ...optional].every((number) => typeof number === "number" && Number.isFinite(number))) {
		return `${name}: a value, the threshold or an option is not a finite number`;
	}
	return undefined;
}

/** Whether `value`, read from a file, is a run's load averages (1, 5 and 15 minutes) at its start and end. */
function isLoad(value: unknown): boolean {
	const load = value as Partial<Record<"start" | "end", unknown>> | undefined;
	return [load?.start, load?.end].every(
		(averages) =>
			Array.isArray(averages) && averages.length === 3 && averages.every((average) => Number.isFinite(average)),
	);
}

/** The number a threshold carries, if one is given. */
function thresholdValue(threshold: Threshold | undefined): number | undefined {
	if (threshold === undefined) return undefined;
	return threshold.kind === "relative" ? threshold.share : threshold.amount;
}

/** The median (the upper middle of an even count), min, max and n of `values`. */
export function summary(values: readonly number[]): {
	readonly median: number;
	readonly min: number;
	readonly max: number;
	readonly n: number;
} {
	const sorted = values.toSorted((a, b) => a - b);
	return { median: sorted[Math.floor(sorted.length / 2)]!, min: sorted[0]!, max: sorted.at(-1)!, n: sorted.length };
}

/** `bytes` in MiB. */
function toMib(bytes: number): number {
	return bytes / 1024 / 1024;
}

/** A metric as its table line shows it: `median 622 ms (min 613, max 745, n 20), cold 646 ms`. */
function formatMetric(metric: Metric): string {
	const digits = digitsOf(metric);
	const value = (number: number) => number.toFixed(digits);
	const unit = metric.unit === "count" ? "" : ` ${metric.unit}`;
	const spread = metric.n === 1 ? "" : ` (min ${value(metric.min)}, max ${value(metric.max)}, n ${metric.n})`;
	const cold = metric.cold === undefined ? "" : `, cold ${value(metric.cold)}${unit}`;
	const budget = metric.budget === undefined ? "" : `, budget ${value(metric.budget)}${unit}`;
	return `${metric.n === 1 ? "" : "median "}${value(metric.median)}${unit}${spread}${cold}${budget}`;
}

/** The decimals a metric prints with: none for whole numbers, one for MiB, else by size (two below 10, one below 100). */
function digitsOf(metric: Metric): number {
	if ([metric.median, metric.min, metric.max, metric.cold ?? 0].every((value) => Number.isInteger(value))) return 0;
	if (metric.unit === "MiB") return 1;
	const size = Math.abs(metric.median);
	return size < 10 ? 2 : size < 100 ? 1 : 0;
}
