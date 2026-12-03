// `npm run bench:compare` (ERNDL-1288): p4's benches run A/B, a base against this checkout, alternating in the same run
// on the same machine (`performance.md`, "How to measure"), and judged metric by metric through the rounds' pairs
// (`verdict.ts`).
//
//   npm run bench:compare -- [--base <ref or directory> | --against p3] [--head <directory>] [--quick] [--prepare]
//                            [bench ...]
//
// - `--base`: a git ref (default `origin/main`; fetch first), checked out and built in the scratch worktree beside this
//   checkout (`checkout.ts`); or an `apps/p4` directory (one with a `bench` folder), run as it is.
// - `--against p3`: the base is p3, run by the head's own benches (`--app p3`, `support/p3-side.ts`); bench names
//   required, as only some benches have a p3 side.
// - `--head`: an `apps/p4` directory, run as it is; default this checkout, built first when its commit or a file
//   changed.
// - `--quick`: 4 rounds instead of 5, and each bench's quick counts (`P4_BENCH_QUICK=1`): for iterations.
// - `--prepare`: builds what the compare needs (the base's scratch, this checkout) and exits; on slayer it runs under
//   `heavy.sh test`, the compare under `heavy.sh bench`, so no build runs on the bench CPUs. The compare prepares as
//   well when something is not built, so it works on any machine.
// - benches: names of `bench/<name>.ts`; default every bench of the head (`bench/` holds benches only: their helpers
//   are in `bench/support/`, the compare in `bench/compare/`).
// Every round runs each bench once on each side, the side going first alternating from round to round; each run is a
// process of its own, in a temporary directory of its own (removed after it), writing its metrics as JSON
// (`support/result.ts`). The planned rounds flag; reruns decide: a bench with a metric past its threshold the worse way
// runs up to `RERUN_ROUNDS` more rounds; one with a regressed metric runs all of them (the regression is confirmed over
// all its rounds). A run that fails is reported at once and its bench leaves the rounds. Prints the machine, the CPUs
// it may use, where every run's JSON is kept, one table of every metric, the load over the runs and the runtime; exits
// 1 when a metric regressed, passed its budget or was measured incompletely, or a run failed, 2 when a metric stayed
// undecided or nothing was compared (`report.ts`), else 0. One compare at a time per checkout (`lockCheckouts`).

import { rmSync } from "node:fs";
import { access, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { cpus, hostname, loadavg, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { type BenchResult, readResult } from "../support/result.ts";
import {
	checkoutOf,
	describeHead,
	lockCheckouts,
	prepareBase,
	prepareHead,
	repositoryOf,
	scratchOf,
} from "./checkout.ts";
import { onEnd, runProcess, stopping } from "./process.ts";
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
if (values.against !== undefined && values.against !== "p3") {
	fail(`bench: --against takes only p3, not ${values.against}`);
}
if (values.against !== undefined && (values.base !== undefined || positionals.length === 0)) {
	fail("bench: --against p3 names its benches and takes no --base");
}
const quick = values.quick;
const baseDir =
	values.base !== undefined && (await exists(join(values.base, "bench"))) ? resolve(values.base) : undefined;
// This checkout, asked once and only when a side is it or its scratch: a compare of two directories needs no checkout.
let ownRepoAsked: Promise<string> | undefined;
const ownRepo = () => {
	ownRepoAsked ??= repositoryOf(OWN);
	return ownRepoAsked;
};
// Every checkout and directory this compare uses: the head's, and the base's (the head's with `--against p3`); a side
// directory that is a checkout's `apps/p4` is that checkout, so every spelling of a side locks the same.
const headPath = values.head === undefined ? await ownRepo() : await checkoutOf(resolve(values.head));
const basePath =
	values.against !== undefined
		? headPath
		: baseDir !== undefined
			? await checkoutOf(baseDir)
			: scratchOf(await ownRepo());
const release = await lockCheckouts([headPath, basePath]).catch((error: Error) => fail(error.message));
const head = await headSide(values.head);
const base =
	values.against === "p3"
		? { name: "base" as const, label: `p3 of ${head.label}`, dir: head.dir, args: ["--app", "p3"] }
		: baseDir !== undefined
			? { name: "base" as const, label: baseDir, dir: baseDir, args: [] }
			: await baseSide(values.base ?? "origin/main");
if (values.prepare) {
	console.log(`prepared: base ${base.label}, head ${head.label}`);
	await release();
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
const failed = new Set<string>();
const loads: number[] = [];
for (let round = 0; round < planned && !stopping(); round++) {
	await runRound(round, `${round + 1}/${planned}`, benches);
}
let rows = judge();
// A bench with a regressed metric stays in the reruns to the end: its regression is confirmed over all its rounds.
const confirming = new Set<string>();
for (let extra = 0; extra < RERUN_ROUNDS && !stopping(); extra++) {
	for (const row of rows) if (row.decides && row.verdict.kind === "regressed") confirming.add(row.bench);
	const inconclusive = rows
		.filter((row) => row.decides && row.verdict.kind === "inconclusive")
		.map((row) => row.bench);
	const open = [...new Set([...confirming, ...inconclusive])].filter((name) => !failed.has(name));
	if (open.length === 0) break;
	await runRound(planned + extra, `${planned + extra + 1} (rerun ${extra + 1}/${RERUN_ROUNDS})`, open);
	rows = judge();
}
// A stopped compare reports nothing: its signal ends it (`process.ts`), with no verdict it did not reach.
if (!stopping()) {
	console.log(`\n${formatRows(rows)}\n`);
	if (loads.length > 0) {
		console.log(`load (1 min) over the runs: ${Math.min(...loads).toFixed(1)} to ${Math.max(...loads).toFixed(1)}`);
	}
	const outcome = outcomeOf(rows, failures);
	for (const line of outcome.lines) console.log(line);
	console.log(`exit ${outcome.code}; runtime ${((performance.now() - started) / 1000).toFixed(0)} s`);
	await release();
	process.exitCode = outcome.code;
}

/** Says `message` and ends the compare with exit 1. */
function fail(message: string): never {
	console.error(message);
	process.exit(1);
}

/** Whether `path` exists. */
function exists(path: string): Promise<boolean> {
	return access(path).then(
		() => true,
		() => false,
	);
}

/** The head: `dir` as it is, else this checkout, built when its commit or a file changed. */
async function headSide(dir: string | undefined): Promise<Side> {
	if (dir !== undefined) return { name: "head", label: resolve(dir), dir: resolve(dir), args: [] };
	const repo = await ownRepo();
	await prepareHead(repo, (line) => console.log(line));
	return { name: "head", label: `${repo} at ${await describeHead(repo)}`, dir: OWN, args: [] };
}

/** The base: `ref` checked out and built in this checkout's scratch worktree. */
async function baseSide(ref: string): Promise<Side> {
	const checkout = await prepareBase(await ownRepo(), ref, (line) => console.log(line));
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
	const status = await readFile("/proc/self/status", "utf8");
	// Linux's status always lists them.
	return /^Cpus_allowed_list:\s*(\S+)/m.exec(status)![1]!;
}

/**
 * Runs round `round` (labelled `label`) of `names`: each once on each side, the side going first by the round. A run
 * that fails is said at once and its bench leaves the rounds (its other side of the round included).
 */
async function runRound(round: number, label: string, names: readonly string[]): Promise<void> {
	for (const name of names) {
		if (failed.has(name)) continue;
		const sides = round % 2 === 0 ? [base, head] : [head, base];
		const pair: { base?: BenchResult; head?: BenchResult } = {};
		const said: string[] = [];
		for (const side of sides) {
			if (stopping()) return;
			if (side.name === "base" && alone.includes(name)) continue;
			const ran = await runBench(side, name, join(kept, `${round + 1}-${name}-${side.name}.json`));
			said.push(`${side.name} ${ran.seconds.toFixed(1)} s${ran.kind === "failed" ? " (failed)" : ""}`);
			if (ran.kind === "failed") {
				const failure = `${name} (${side.name}, round ${round + 1}): ${ran.reason}`;
				console.log(`FAILED: ${failure}`);
				failures.push(failure);
				failed.add(name);
				break;
			}
			loads.push(ran.result.load.start[0]!, ran.result.load.end[0]!);
			pair[side.name] = ran.result;
		}
		rounds.get(name)!.push(pair);
		console.log(`round ${label} ${name}: ${said.join(", ")} (load ${loadavg()[0]!.toFixed(1)})`);
	}
}

/** Every bench's rows over its rounds so far; a bench that failed has none (its failure is reported). */
function judge(): Row[] {
	return [...rounds]
		.filter(([name]) => !failed.has(name))
		.flatMap(([name, benchRounds]) => compareBench(name, benchRounds));
}

/**
 * Runs the bench `name` of `side` once, in a process group of its own with a temporary directory of its own (its
 * `TMPDIR`: what the bench and the servers it launches write there goes with it, however the run ends), and reads the
 * metrics it wrote (kept as `keep`).
 */
async function runBench(side: Side, name: string, keep: string): Promise<Run> {
	const run = await mkdtemp(join(tmpdir(), "p4-bench-run-"));
	const removeRun = onEnd(() => rmSync(run, { recursive: true, force: true }));
	const json = join(run, "result.json");
	const began = performance.now();
	try {
		const flags = ["--conditions=source", "--disable-warning=ExperimentalWarning"];
		const finished = await runProcess(process.execPath, [...flags, benchFile(side.dir, name), ...side.args], {
			cwd: side.dir,
			env: { ...process.env, TMPDIR: run, P4_BENCH_JSON: json, P4_BENCH_QUICK: quick ? "1" : "0" },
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
		const read = readResult(text);
		if (read.kind === "invalid") {
			return { kind: "failed", reason: `its results are invalid: ${read.reason}`, seconds };
		}
		return { kind: "ran", result: read.result, seconds };
	} finally {
		removeRun();
	}
}
