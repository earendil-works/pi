// `npm run bench:compare` (ERNDL-1288): p4's benches run A/B, a base against this checkout, alternating in the same
// run on the same machine (`performance.md`, "How to measure"), and judged metric by metric through the rounds' pairs
// (`verdict.ts`, D36).
//
//   npm run bench:compare -- [--base <ref or directory> | --against p3] [--head <directory>] [--quick] [--prepare]
//                            [bench ...]
//
// - `--base`: a git ref (default `origin/main`; fetch first), checked out and built in the scratch worktree beside this
//   checkout (`checkout.ts`); or an `apps/p4` directory (one with a `bench` folder), run as it is.
// - `--against p3`: the base is p3, run by the head's own benches (`--app p3`, `support/p3-side.ts`); bench names
//   required, as only some benches have a p3 side.
// - `--head`: an `apps/p4` directory, run as it is; default this checkout, built first when its packages changed.
// - `--quick`: 4 rounds instead of 5, and each bench's quick counts (`P4_BENCH_QUICK=1`): for iterations.
// - `--prepare`: builds what the compare needs (the base's scratch, this checkout) and exits; on slayer it runs under
//   `heavy.sh test`, the compare under `heavy.sh bench`, so no build runs on the bench CPUs (D257). The compare
//   prepares as well when something is not built, so it works on any machine.
// - benches: names of `bench/<name>.ts`; default every bench of the head (`bench/` holds benches only: their helpers
//   are in `bench/support/`, the compare in `bench/compare/`).
// Every round runs each bench once on each side, the side going first alternating from round to round; each run is a
// process of its own writing its metrics as JSON (`support/result.ts`). The planned rounds flag; reruns decide: a
// bench with a metric past its threshold the worse way runs up to `RERUN_ROUNDS` more rounds, whether its rounds
// disagreed (inconclusive) or agreed (regressed: confirmed over all its rounds, D283). Prints the machine, the CPUs it may use, the
// load over the runs, where every run's JSON is kept, one table of every metric and the runtime; exits 1 when a
// metric regressed or passed its budget or a run failed, 2 when a metric stayed undecided or nothing was compared
// (`report.ts`), else 0. One compare at a time per checkout (`lockCompare`).

import { rmSync } from "node:fs";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { cpus, hostname, loadavg, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { BenchResult } from "../support/result.ts";
import { describeHead, exists, lockCompare, prepareBase, prepareHead, repositoryOf } from "./checkout.ts";
import { onEnd, runProcess } from "./process.ts";
import { formatRows, outcomeOf } from "./report.ts";
import { compareBench, type Round, type Row } from "./verdict.ts";

/** One side of the compare: which it is, what it is, the `apps/p4` directory it runs and its benches' arguments. */
type Side = {
	readonly name: "base" | "head";
	readonly label: string;
	readonly dir: string;
	readonly args: readonly string[];
};

/** What one run of a bench gave. */
type Run =
	| { readonly kind: "ran"; readonly result: BenchResult; readonly seconds: number }
	| { readonly kind: "failed"; readonly reason: string; readonly seconds: number };

/** Rounds of a full compare and of a quick one: with 4 or more, a regression needs all but one in five to agree. */
const ROUNDS = { full: 5, quick: 4 };

/**
 * How many rounds more a bench with an inconclusive or regressed metric runs at most. A regressed metric runs all of
 * them: on the same code, a few-ms metric moved +12.3 % with 4 of 4 rounds worse (`apply`'s nothing-changed apply,
 * 2026-11-30), which only more rounds tell from a regression.
 */
const RERUN_ROUNDS = 5;

/** How long one run of a bench may take before it is stopped and counted failed (the longest takes about 2 minutes). */
const RUN_LIMIT_MS = 20 * 60_000;

/** This checkout's `apps/p4`. */
const OWN = fileURLToPath(new URL("../../", import.meta.url));

const started = performance.now();
const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		base: { type: "string" },
		against: { type: "string" },
		head: { type: "string" },
		quick: { type: "boolean", default: false },
		prepare: { type: "boolean", default: false },
	},
});
if (
	values.against !== undefined &&
	(values.against !== "p3" || values.base !== undefined || positionals.length === 0)
) {
	fail("bench: --against p3 names its benches and takes no --base");
}
const quick = values.quick;
const baseDir =
	values.base !== undefined && (await exists(join(values.base, "bench"))) ? resolve(values.base) : undefined;
// The lock covers the scratch worktree and the head's build: this checkout's, unless the head is a directory given
// and nothing of this checkout is used.
const lockKey =
	values.head !== undefined && (baseDir !== undefined || values.against !== undefined)
		? resolve(values.head)
		: await repositoryOf(OWN);
try {
	lockCompare(lockKey);
} catch (error) {
	fail((error as Error).message);
}
const head = await headSide(values.head);
const base =
	values.against === "p3"
		? { name: "base" as const, label: `p3 of ${head.label}`, dir: head.dir, args: ["--app", "p3"] }
		: baseDir !== undefined
			? { name: "base" as const, label: baseDir, dir: baseDir, args: [] }
			: await baseSide(values.base ?? "origin/main");
if (values.prepare) {
	console.log(`prepared: base ${base.label}, head ${head.label}`);
	process.exit(0);
}
const benches = positionals.length > 0 ? positionals : await benchesIn(head.dir);
for (const name of benches) {
	if (!(await exists(benchFile(head.dir, name)))) fail(`bench: the head has no bench ${benchFile(head.dir, name)}`);
}
const alone: string[] = [];
for (const name of benches) if (!(await exists(benchFile(base.dir, name)))) alone.push(name);

// Every run's JSON is kept here, for the report and for a look at the rounds behind a verdict.
const kept = await mkdtemp(join(tmpdir(), "p4-bench-compare-runs-"));
console.log(
	`machine: ${hostname()}, ${cpus().length} cores, CPUs allowed ${await allowedCpus()}, Node ${process.versions.node}`,
);
console.log(`every run's results: ${kept}`);
console.log(`base: ${base.label}${base.args.length === 0 ? "" : ` (${base.args.join(" ")})`}\nhead: ${head.label}`);
const planned = quick ? ROUNDS.quick : ROUNDS.full;
console.log(
	`${planned} rounds${quick ? " (quick)" : ""}, the side going first alternating; benches: ${benches.join(", ")}`,
);
for (const name of alone) console.log(`${name}: the base has no such bench; the head runs alone`);
const rounds = new Map<string, Round[]>(benches.map((name) => [name, []]));
const failures: string[] = [];
const loads: number[] = [];
for (let round = 0; round < planned; round++) await runRound(round, `${round + 1}/${planned}`, benches);
let rows = judge();
for (let extra = 0; extra < RERUN_ROUNDS; extra++) {
	const open = new Set(
		// Past the threshold the worse way: inconclusive, or regressed and confirmed only by the reruns.
		rows
			.filter((row) => row.decides && (row.verdict.kind === "inconclusive" || row.verdict.kind === "regressed"))
			.map((row) => row.bench),
	);
	if (open.size === 0) break;
	await runRound(planned + extra, `${planned + extra + 1} (rerun ${extra + 1}/${RERUN_ROUNDS})`, [...open]);
	rows = judge();
}
console.log(`\n${formatRows(rows)}\n`);
if (loads.length > 0) {
	console.log(`load (1 min) over the runs: ${Math.min(...loads).toFixed(1)} to ${Math.max(...loads).toFixed(1)}`);
}
const outcome = outcomeOf(rows, failures);
for (const line of outcome.lines) console.log(line);
console.log(`exit ${outcome.code}; runtime ${((performance.now() - started) / 1000).toFixed(0)} s`);
process.exitCode = outcome.code;

/** Says `message` and ends the compare with exit 1. */
function fail(message: string): never {
	console.error(message);
	process.exit(1);
}

/** The head: `dir` as it is, else this checkout, built when its packages changed. */
async function headSide(dir: string | undefined): Promise<Side> {
	if (dir !== undefined) return { name: "head", label: resolve(dir), dir: resolve(dir), args: [] };
	const repo = await repositoryOf(OWN);
	await prepareHead(repo, (line) => console.log(line));
	return { name: "head", label: `${repo} at ${await describeHead(repo)}`, dir: OWN, args: [] };
}

/** The base: `ref` checked out and built in this checkout's scratch worktree. */
async function baseSide(ref: string): Promise<Side> {
	const checkout = await prepareBase(await repositoryOf(OWN), ref, (line) => console.log(line));
	return { name: "base", label: `${ref} at ${checkout.sha}`, dir: checkout.dir, args: [] };
}

/** The benches of the `apps/p4` directory `dir`: every `bench/*.ts` file (the folder holds benches only). */
async function benchesIn(dir: string): Promise<string[]> {
	const entries = await readdir(join(dir, "bench"), { withFileTypes: true });
	return entries
		.filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
		.map((entry) => entry.name.slice(0, -".ts".length))
		.toSorted();
}

/** The file of the bench `name` in the `apps/p4` directory `dir`. */
function benchFile(dir: string, name: string): string {
	return join(dir, "bench", `${name}.ts`);
}

/** The CPUs this process may run on (`taskset`'s pinning; `heavy.sh bench` gives 0-7), from Linux's `/proc`. */
async function allowedCpus(): Promise<string> {
	const status = await readFile("/proc/self/status", "utf8").catch(() => "");
	return /^Cpus_allowed_list:\s*(\S+)/m.exec(status)?.[1] ?? "(unknown)";
}

/** Runs round `round` (labelled `label`) of `names`: each once on each side, the side going first by the round. */
async function runRound(round: number, label: string, names: readonly string[]): Promise<void> {
	for (const name of names) {
		const sides = round % 2 === 0 ? [base, head] : [head, base];
		const pair: { base?: BenchResult; head?: BenchResult } = {};
		const said: string[] = [];
		for (const side of sides) {
			if (side.name === "base" && alone.includes(name)) continue;
			const ran = await runBench(side, name, join(kept, `${round + 1}-${name}-${side.name}.json`));
			said.push(`${side.name} ${ran.seconds.toFixed(1)} s${ran.kind === "failed" ? " (failed)" : ""}`);
			if (ran.kind === "failed") {
				failures.push(`${name} (${side.name}, round ${round + 1}): ${ran.reason}`);
				continue;
			}
			loads.push(ran.result.load.start[0]!, ran.result.load.end[0]!);
			pair[side.name] = ran.result;
		}
		rounds.get(name)!.push(pair);
		console.log(`round ${label} ${name}: ${said.join(", ")} (load ${loadavg()[0]!.toFixed(1)})`);
	}
}

/** Every bench's rows over its rounds so far. */
function judge(): Row[] {
	return [...rounds].flatMap(([name, benchRounds]) => compareBench(name, benchRounds));
}

/** Runs the bench `name` of `side` once, in a process of its own, and reads the metrics it wrote (kept as `keep`). */
async function runBench(side: Side, name: string, keep: string): Promise<Run> {
	const scratch = await mkdtemp(join(tmpdir(), "p4-bench-run-"));
	const removeScratch = onEnd(() => rmSync(scratch, { recursive: true, force: true }));
	const json = join(scratch, "result.json");
	const began = performance.now();
	try {
		const flags = ["--conditions=source", "--disable-warning=ExperimentalWarning"];
		const finished = await runProcess(process.execPath, [...flags, benchFile(side.dir, name), ...side.args], {
			cwd: side.dir,
			env: { ...process.env, P4_BENCH_JSON: json, P4_BENCH_QUICK: quick ? "1" : "0" },
			limitMs: RUN_LIMIT_MS,
		});
		const seconds = (performance.now() - began) / 1000;
		if (finished.kind === "timed out") {
			return { kind: "failed", reason: `stopped after ${RUN_LIMIT_MS / 60_000} min:\n${finished.tail}`, seconds };
		}
		if (finished.code !== 0) return { kind: "failed", reason: `exit ${finished.code}:\n${finished.tail}`, seconds };
		const text = await readFile(json, "utf8").catch(() => undefined);
		if (text === undefined) return { kind: "failed", reason: "it wrote no results", seconds };
		await writeFile(keep, text);
		// The file the bench just wrote through `result.ts`.
		return { kind: "ran", result: JSON.parse(text) as BenchResult, seconds };
	} finally {
		removeScratch();
	}
}
