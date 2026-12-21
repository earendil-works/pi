// Pi Roam's test runner (`npm test`, `npm run test:page`; testing.md "Running the suite"): every test file of apps/roam
// in processes of their own, as many at once as the machine takes, planned by `test-plan.ts` from the recorded timings
// (`test/timings.json`): longest first, the slow cases in a lane of
// their own from the start, the page stand-ins grouped a few files per process, the heavy end-to-end files a few at
// once. With browser tests asked for (PI_ROAM_BROWSER_TESTS=1
// and CHROMIUM_BIN) the files that have them run in a pool of their own after the others, fewer at once; without, they
// run with the rest and their browser cases skip. The stand-ins' groups run beside the files.
//
//   node scripts/test.ts [files...] [--page | --no-page] [--ungrouped] [--serial] [--concurrency <n>]
//     [--browser-concurrency <n>] [--heavy-concurrency <n>] [--groups <n>]
//     [--file-timeout <seconds>] [--logs <dir>] [--timings <file>] [--record] [--changed [--range <a..b>]]
//     [--name <pattern>]... [--node-arg <arg>]...
//
// - files: only these (paths relative to apps/roam; a `.tsx` one is a stand-in file); default every test file.
// - --name: only the cases whose name matches one of the patterns (Node's `--test-name-pattern`, a regular expression),
//   each file whole in one process: Node runs a case matching any name pattern, so a slow lane's pattern would widen
//   the selection. Not with --record: the files' times would be the chosen cases'.
// - --node-arg: an argument for Node in every test process, before the test's own (`--node-arg=--import=<hook>`,
//   `--node-arg=--cpu-prof`); repeat it for several.
// - --page: the stand-ins only (`npm run test:page`); --no-page: the `.test.ts` files only.
// - --ungrouped: each stand-in file in a process of its own (it catches a file that leaves state behind for the next
//   one in its group); --serial: one process at a time, each file whole, nothing grouped or moved to the slow lane.
// - --concurrency (or PI_ROAM_TEST_CONCURRENCY), --browser-concurrency, --heavy-concurrency, --groups: override the counts
//   `concurrencyFor` picks from this machine's CPUs (as this process may use them) and memory.
// - --changed (with browser tests asked for): run the browser files the change needs (`test-changes.ts`): every one
//   for the base (except the page stand-ins), Chord, Durable, browser harness, runner or Pi Roam's dependencies, else
//   changed files, a changed plugin's own files and those importing a changed plugin or test helper.
//   The three hot-swap lanes run only for a change to hot swap. A browser file left out
//   still runs its other cases. The change: --range <a..b>, else the merge base with origin/main to the working tree.
//   It prints which browser files run and why.
// - --record: write this run's timings of the files that passed back into the timings file (`npm run test:timings`
//   records a whole run). The file is this checkout's own (gitignored): without it every file counts as unknown.
//
// Every process gets a hard limit (--file-timeout, default 1800 s: a hang outside any case, where Node's
// --test-timeout does not reach, such as a stuck exit) and runs in a process group of its own (not on Windows), stopped
// with everything it started at the limit or when this runner gets SIGINT or SIGTERM; what left the group (a launched
// copy's detached supervisor) ends with the job at its limit on Linux (`PI_ROAM_TEST_JOB`), else at the run's end with every
// process the run launched (`test-temp.ts`). Each job's output goes to
// <logs>/<job>.log (default a new temporary folder); stdout gets one line per job as it ends, then the failed jobs'
// logs (indented) and the totals as Node's spec reporter prints them (ℹ tests, pass, fail, cancelled, todo). Exit 1
// if any job failed. Every job shares the run's facet build cache (`PI_ROAM_FACET_CACHE`: a new folder removed when the
// runner exits, however it ends but a SIGKILL; one the caller named is used as it is and kept), so the checkout's plugin
// facets are built once a run.

import { type ChildProcess, spawn } from "node:child_process";
import {
	appendFileSync,
	closeSync,
	globSync,
	mkdirSync,
	mkdtempSync,
	openSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { availableParallelism, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, stripVTControlCharacters } from "node:util";
import { browserSelection, changedFiles } from "./test-changes.ts";
import {
	type Concurrency,
	concurrencyFor,
	type FileTiming,
	fileJobs,
	groupJobs,
	hasSlowCases,
	isHeavy,
	type Job,
	STAND_IN_FILES,
	slowJobs,
	TEST_FILES,
	type Timings,
} from "./test-plan.ts";
import { endJobLeftovers, GRACE_MS, setTestTemp, signalGroup } from "./test-temp.ts";

const ROAM = fileURLToPath(new URL("..", import.meta.url));
const TIMINGS = join(ROAM, "test", "timings.json");

// Node's on-disk compile cache for the test processes (session workers have their own, below): a test
// process loads about 5,000 source files, and warm it starts in about half the time. Kept under the repository's
// node_modules unless the environment names one.
process.env.NODE_COMPILE_CACHE ??= join(ROAM, "..", "..", "node_modules", ".cache", "node-compile");

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		page: { type: "boolean", default: false },
		"no-page": { type: "boolean", default: false },
		ungrouped: { type: "boolean", default: false },
		serial: { type: "boolean", default: false },
		concurrency: { type: "string" },
		"browser-concurrency": { type: "string" },
		"heavy-concurrency": { type: "string" },
		groups: { type: "string" },
		"file-timeout": { type: "string", default: "1800" },
		logs: { type: "string" },
		timings: { type: "string", default: TIMINGS },
		record: { type: "boolean", default: false },
		changed: { type: "boolean", default: false },
		range: { type: "string" },
		name: { type: "string", multiple: true, default: [] },
		"node-arg": { type: "string", multiple: true, default: [] },
	},
});

if (values.record && values.name.length > 0) {
	console.error("Pi Roam tests: --record times whole files, not the cases --name chooses");
	process.exit(2);
}

/** What every test process gets before its job's own arguments: the caller's Node arguments and name patterns. */
const CALLER_ARGS = [...values["node-arg"], ...values.name.map((name) => `--test-name-pattern=${name}`)];

/**
 * Run a file directly: node:test runs it and the spec reporter in the same process. Only groups need `--test`,
 * with `--test-isolation=none`. Otherwise Node starts another process and sends its events over a pipe: force exit
 * can drop the last events before the reporter ever sees them, even with `--test-reporter-destination`.
 */
const NODE_TEST = [
	"--conditions=source",
	"--disable-warning=ExperimentalWarning",
	"--test-timeout=120000",
	"--test-force-exit",
	"--test-reporter=spec",
];

/** A stand-in file's register, loaded before it (testing.md, "The page, stand-ins"). */
const PAGE_REGISTER = ["--import", "@earendil-works/pi-roam/v1/testing/page"];

const timings: Timings = readTimings(values.timings);
const concurrency = pickConcurrency();
const fileTimeoutMs = Number(values["file-timeout"]) * 1000;
const logs = values.logs ?? mkdtempSync(join(tmpdir(), "pi-roam-test-"));
mkdirSync(logs, { recursive: true });

const { files, browserFiles, pageFiles, slowFiles, heavyFiles } = selectFiles();
const heavyTests = new Set(heavyFiles);
const browserTests = process.env.PI_ROAM_BROWSER_TESTS === "1" && process.env.CHROMIUM_BIN !== undefined;
// The serial run and a run of cases by name run each file whole, its slow cases with the rest.
const slow = new Set(values.serial || values.name.length > 0 ? [] : slowFiles);
const browserRun = browserTests ? selectBrowserFiles() : [];
const leftOut = browserFiles.filter((file) => !browserRun.includes(file));
const filePool = [
	...fileJobs(browserTests ? files : [...files, ...browserFiles], timings, slow, heavyTests),
	// A browser file left out still runs its other cases, its browser cases skipped as without browser tests.
	...fileJobs(browserTests ? leftOut : [], timings, slow, heavyTests).map((job) => ({
		...job,
		withoutBrowser: true as const,
	})),
].sort((a, b) => (b.seconds ?? Number.POSITIVE_INFINITY) - (a.seconds ?? Number.POSITIVE_INFINITY));
const browserJobs = fileJobs(browserRun, timings, slow, heavyTests);
const slowPool = slowJobs([...slow], timings);
/** How many jobs a file runs as when it is more than one (its slow cases and the rest): recorded once all passed. */
const partCounts = new Map<string, number>();
for (const job of [...filePool, ...browserJobs, ...slowPool]) {
	if (job.partOf !== undefined) partCounts.set(job.partOf, (partCounts.get(job.partOf) ?? 0) + 1);
}
const pagePool =
	values.ungrouped || values.serial ? fileJobs(pageFiles, timings) : groupJobs(pageFiles, timings, concurrency.groups);

console.log(
	`Pi Roam tests: ${files.length + browserFiles.length} files (${slow.size} with slow cases), ${pageFiles.length} stand-in files; ` +
		`${concurrency.files} at once (browser ${concurrency.browser}, heavy ${concurrency.heavy}, stand-in groups ` +
		`${values.ungrouped || values.serial ? "none" : concurrency.groups}); logs in ${logs}`,
);

// The run's facet build cache (`PI_ROAM_FACET_CACHE`, `src/api/v1/testing/facet-cache.ts`): a directory every job shares,
// made for this run and removed when this process exits however it ends (its end, a stop, an error it did not catch;
// not a SIGKILL), so no kept facet outlives the run; one the caller named is used as it is and left to the caller.
if (process.env.PI_ROAM_FACET_CACHE === undefined) {
	const facetCache = mkdtempSync(join(tmpdir(), "pi-roam-facet-cache-"));
	process.env.PI_ROAM_FACET_CACHE = facetCache;
	process.on("exit", () => rmSync(facetCache, { recursive: true, force: true }));
}

const running = new Set<ChildProcess>();
/** The jobs sent SIGTERM. */
const terminatedJobs = new WeakSet<ChildProcess>();
let jobCount = 0;
// A stop (SIGINT, SIGTERM) stops every job's process group, then exits: the exit ends the rest under the run's folder.
const runTemp = setTestTemp(() => {
	for (const child of running) signal(child, "SIGTERM");
});
// Session workers start with a Pi's own compile cache. A test may share just that cache across its fresh servers
// (`warmWorkers` in test/worker-cache.ts). A nested run, too, gets its own, removed with its temporary folder.
process.env.PI_ROAM_TEST_WORKER_CACHE = join(runTemp, "worker-cache");
mkdirSync(process.env.PI_ROAM_TEST_WORKER_CACHE, { mode: 0o700 });

const totals = { tests: 0, pass: 0, fail: 0, cancelled: 0, todo: 0 };
const failed: Job[] = [];
const recorded: Record<string, FileTiming> = {};
const partSeconds = new Map<string, number[]>();

// The slow cases and the stand-ins' groups beside the files from the start; the browser files after the others, fewer
// at once. The slow cases wait out real bounds, idle: all of them at once (no more than the files' count).
const slowCases = runPool(slowPool, concurrency.files, []);
const pages = runPool(pagePool, values.serial ? 1 : concurrency.groups, PAGE_REGISTER);
await runPool(filePool, values.serial ? 1 : concurrency.files, []);
await runPool(browserJobs, values.serial ? 1 : concurrency.browser, []);
await pages;
await slowCases;

if (values.record) writeTimings(values.timings);
for (const job of failed) {
	console.log(`\n✖ ${job.name} (log ${logOf(job)}):`);
	console.log(
		readFileSync(logOf(job), "utf8")
			.split("\n")
			.map((line) => `  │ ${line}`)
			.join("\n"),
	);
}
console.log("");
for (const [name, value] of Object.entries(totals)) console.log(`ℹ ${name} ${value}`);
console.log(`ℹ jobs failed ${failed.length}`);
// Let stdout drain: a failed job's log can be larger than the pipe to the caller.
process.exitCode = failed.length === 0 ? 0 : 1;

/** The recorded timings at `path`; none when it is missing (every file then counts as unknown: first). */
function readTimings(path: string): Timings {
	try {
		return JSON.parse(readFileSync(path, "utf8")) as Timings;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
		throw error;
	}
}

/** The counts for this machine, each overridden by its option (the files' also by PI_ROAM_TEST_CONCURRENCY). */
function pickConcurrency(): Concurrency {
	const picked = concurrencyFor(availableParallelism(), totalmem());
	const given = (option: string | undefined, fallback: number): number =>
		option === undefined ? fallback : Math.max(1, Number(option));
	return {
		files: given(values.concurrency ?? process.env.PI_ROAM_TEST_CONCURRENCY, picked.files),
		browser: given(values["browser-concurrency"], picked.browser),
		heavy: given(values["heavy-concurrency"], picked.heavy),
		groups: given(values.groups, picked.groups),
	};
}

/** The files to run: the ones named, else every test file; the browser files apart, the stand-ins apart. */
function selectFiles(): {
	files: string[];
	browserFiles: string[];
	pageFiles: string[];
	slowFiles: string[];
	heavyFiles: string[];
} {
	const named = positionals.map((file) => (file.endsWith(".tsx") && !file.startsWith("./") ? `./${file}` : file));
	const all =
		named.length > 0
			? named
			: [
					...(values.page ? [] : globSync([...TEST_FILES], { cwd: ROAM })),
					...(values["no-page"]
						? []
						: globSync([...STAND_IN_FILES], {
								cwd: ROAM,
							}).map((file) => `./${file}`)),
				];
	const pageFiles = all.filter((file) => file.endsWith(".tsx"));
	const ts = all.filter((file) => !file.endsWith(".tsx")).sort();
	const source = new Map(ts.map((file) => [file, readFileSync(join(ROAM, file), "utf8")]));
	// A file with browser cases says so: it reads `BROWSER_SKIP` (or PI_ROAM_BROWSER_TESTS itself) to skip them.
	const browser = (file: string): boolean => /BROWSER_SKIP|PI_ROAM_BROWSER_TESTS/.test(source.get(file) ?? "");
	return {
		files: ts.filter((file) => !browser(file)),
		browserFiles: ts.filter(browser),
		pageFiles: pageFiles.sort(),
		slowFiles: ts.filter((file) => hasSlowCases(source.get(file) ?? "")),
		heavyFiles: ts.filter((file) => isHeavy(source.get(file) ?? "")),
	};
}

/**
 * The browser files to run with browser tests: all of them, or with --changed those the range needs
 * (`test-changes.ts`), printing which and why.
 */
function selectBrowserFiles(): string[] {
	if (!values.changed) return browserFiles;
	const read = (path: string): string | undefined => {
		try {
			return readFileSync(join(ROAM, path), "utf8");
		} catch {
			return undefined;
		}
	};
	const { files, allExceptLanes } = browserSelection(changedFiles(values.range), browserFiles, read);
	console.log(`Pi Roam tests: ${files.size} of ${browserFiles.length} browser files:`);
	if (allExceptLanes !== undefined) console.log(`  all ordinary browser files: ${allExceptLanes}`);
	for (const [file, why] of files) {
		if (why !== allExceptLanes) console.log(`  ${file}: ${why}`);
	}
	return [...files.keys()];
}

/**
 * Runs `jobs` at most `at` at once, in their order, the heavy ones at most `concurrency.heavy` at once: a free lane
 * takes the first job it may start. `extra` goes before each job's own arguments (the stand-ins' register).
 */
async function runPool(jobs: readonly Job[], at: number, extra: readonly string[]): Promise<void> {
	const pending = [...jobs];
	let heavy = 0;
	const waiting: (() => void)[] = [];
	const lane = async (): Promise<void> => {
		for (;;) {
			const next = pending.findIndex((job) => !job.heavy || heavy < concurrency.heavy);
			if (next === -1) {
				if (pending.length === 0) return;
				await new Promise<void>((resolve) => waiting.push(resolve));
				continue;
			}
			const [job] = pending.splice(next, 1);
			if (job.heavy) heavy++;
			await runJob(job, extra);
			if (!job.heavy) continue;
			heavy--;
			for (const wake of waiting.splice(0)) wake();
		}
	};
	await Promise.all(Array.from({ length: Math.min(at, jobs.length) }, lane));
}

/** Runs one job's process; counts its totals, records its timing when it passed, keeps it among the failed if not. */
function runJob(job: Job, extra: readonly string[]): Promise<void> {
	return new Promise((resolve) => {
		const start = performance.now();
		// Marks everything the job starts, also what leaves its process group (Linux reads it back after a timeout): a
		// name under the run's folder, unique among every run's jobs (no folder of that name is made).
		const marker = join(runTemp, `job-${++jobCount}`);
		const env: NodeJS.ProcessEnv = { ...process.env, PI_ROAM_TEST_JOB: marker };
		if (job.withoutBrowser) delete env.PI_ROAM_BROWSER_TESTS;
		if (!job.args.includes("--test")) env.PI_ROAM_TEST_ENTRY = realpathSync(join(ROAM, job.files[0]));
		// Node writes stdout and stderr synchronously to a regular file. A pipe can still have writes queued
		// when --test-force-exit ends the process, losing the end of the report.
		const log = logOf(job);
		const fd = openSync(log, "w");
		const child = spawn(process.execPath, [...NODE_TEST, ...CALLER_ARGS, ...extra, ...job.args, ...job.files], {
			cwd: ROAM,
			env,
			stdio: ["ignore", fd, fd],
			detached: process.platform !== "win32",
		});
		closeSync(fd);
		running.add(child);
		let timedOut = false;
		const term = setTimeout(() => {
			timedOut = true;
			signal(child, "SIGTERM");
		}, fileTimeoutMs);
		const kill = setTimeout(() => signal(child, "SIGKILL"), fileTimeoutMs + 10_000);
		// A process that could not start (its `close` follows, with a code that fails the job) says why in its log.
		child.on("error", (error) =>
			appendFileSync(log, `✖ Pi Roam tests: the job's process failed: ${error.message}\n`),
		);
		child.on("close", (code, exitSignal) => {
			clearTimeout(term);
			clearTimeout(kill);
			running.delete(child);
			const seconds = (performance.now() - start) / 1000;
			if (timedOut) {
				appendFileSync(log, `\n✖ Pi Roam tests: the job ran past ${fileTimeoutMs / 1000} s and was stopped\n`);
				endLeftovers(marker, log);
			}
			const ok = code === 0 && !timedOut;
			count(stripVTControlCharacters(readFileSync(log, "utf8")), ok ? "pass" : "fail");
			if (ok) note(job, seconds);
			else failed.push(job);
			const why = ok ? "" : `, exit ${code ?? exitSignal}${timedOut ? ", timed out" : ""}`;
			console.log(`${ok ? "✔" : "✖"} ${job.name} (${seconds.toFixed(1)} s${why})`);
			resolve();
		});
	});
}

/**
 * Ends what a stopped job left running outside its process group (a launched copy's supervisor, detached), found by
 * its `PI_ROAM_TEST_JOB`: SIGTERM, SIGKILL after the grace. Only where processes say their environment (Linux); elsewhere
 * the run's end ends them with the rest it launched (`test-temp.ts`). The timer doesn't hold the run open: if the run
 * ends first, its end takes over those still alive.
 */
function endLeftovers(marker: string, log: string): void {
	const leftovers = endJobLeftovers(marker);
	// Armed also when it sent none: the group's own SIGTERM came first, and a process that outlives it still gets its
	// SIGKILL (the group's own is cleared once the job's process ends). One found later gets a grace of its own.
	const escalate = (): void => {
		const next = leftovers.escalate();
		if (next !== undefined) setTimeout(escalate, next).unref();
	};
	setTimeout(escalate, GRACE_MS).unref();
	if (leftovers.sent === 0) return;
	const sent = `${leftovers.sent} process${leftovers.sent === 1 ? "" : "es"}`;
	appendFileSync(log, `✖ Pi Roam tests: sent SIGTERM to ${sent} the job left running\n`);
}

/** Adds the spec reporter's totals. Without a report (a file that exits itself), count the file as `node --test` does. */
function count(output: string, result: "pass" | "fail"): void {
	const read = (name: string): number =>
		Number(output.match(new RegExp(`^ℹ ${name} (\\d+)$`, "m"))?.[1] ?? Number.NaN);
	if (Number.isNaN(read("tests"))) {
		totals.tests += 1;
		totals[result] += 1;
		return;
	}
	for (const name of Object.keys(totals) as (keyof typeof totals)[]) totals[name] += read(name);
}

/**
 * Keeps a passed job's timing for --record: a file's seconds; a file run as its slow cases and the rest, their sum once
 * both passed. A group's files are not timed one by one.
 */
function note(job: Job, seconds: number): void {
	if (job.files.length !== 1) return;
	const file = job.files[0];
	if (job.partOf === undefined) {
		recorded[file] = { seconds: Math.round(seconds * 10) / 10 };
		return;
	}
	const done = [...(partSeconds.get(file) ?? []), seconds];
	partSeconds.set(file, done);
	if (done.length !== partCounts.get(file)) return;
	recorded[file] = { seconds: Math.round(done.reduce((sum, each) => sum + each, 0) * 10) / 10 };
}

/** Writes the recorded timings into the file at `path`, over what it had for those files, sorted by path. */
function writeTimings(path: string): void {
	const merged: Record<string, FileTiming> = { ...readTimings(path), ...recorded };
	const sorted = Object.fromEntries(Object.entries(merged).sort(([a], [b]) => (a < b ? -1 : 1)));
	writeFileSync(`${path}.tmp`, `${JSON.stringify(sorted, null, "\t")}\n`);
	renameSync(`${path}.tmp`, path);
	console.log(`Pi Roam tests: recorded ${Object.keys(recorded).length} files' timings in ${path}`);
}

/** A job's log file. */
function logOf(job: Job): string {
	return join(logs, `${job.name.replace(/^\.\//, "").replaceAll("/", "__")}.log`);
}

/**
 * Signals `child`'s process group (the test file's node and everything it started), or `child` alone on Windows. A
 * job gets one SIGTERM, also when the runner is stopped while a job stopped at its limit still ends: a second ends a
 * Node process that handles the first with `process.once`.
 */
function signal(child: ChildProcess, name: NodeJS.Signals): void {
	if (name === "SIGTERM") {
		if (terminatedJobs.has(child)) return;
		terminatedJobs.add(child);
	}
	try {
		if (process.platform === "win32" || child.pid === undefined) child.kill(name);
		else signalGroup(child.pid, name);
	} catch {
		// It ended already.
	}
}
