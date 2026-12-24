// Pi Roam's test runner (`npm test`, `npm run test:page`; testing.md "Running the suite"): every test file of apps/roam
// in processes of their own, as many at once as the machine takes, planned by `test-plan.ts` from the recorded timings
// (`test/timings.json`, else estimated from each file's source): longest first, the slow cases in a lane of
// their own from the start, the component tests grouped a few files per process, the heavy
// end-to-end files a few at once. One pool runs them all, each taking its share of the machine. The component tests run
// wherever the machine has a Chromium (`chromium-path.ts`); the page tests' browser cases only when asked for as well
// (PI_ROAM_BROWSER_TESTS=1), their files then taking a larger share. What did not run is said last, with how to run it.
// Before a run the local pi-env daemon is put in place when it is missing (a build of the same sources is reused):
// without it the files that need one would each fail, some only after minutes of waiting.
//
//   node scripts/test.ts [files...] [--page | --no-page] [--ungrouped] [--serial] [--concurrency <n>]
//     [--browser-concurrency <n>] [--heavy-concurrency <n>] [--component-seconds <n>]
//     [--shard <i>/<n>] [--file-timeout <seconds>] [--logs <dir>] [--timings <file>] [--record] [--changed [--range <a..b>]]
//     [--name <pattern>]... [--shuffle <seed>] [--node-arg <arg>]... [--slow-pages <n>]
//
// - files: only these (paths relative to apps/roam, or whole ones; a `.tsx` one is a component test); default every
//   test file.
// - --name: only the cases whose name matches one of the patterns (Node's `--test-name-pattern`, a regular expression),
//   each file whole in one process: Node runs a case matching any name pattern, so a slow lane's pattern would widen
//   the selection. Not with --record: the files' times would be the chosen cases'.
// - --shuffle: each file's suites and cases in an order made from the seed (a number, the same order for the same one):
//   a case that counts on one before it fails, state one leaves for the next shows.
// - --node-arg: an argument for Node in every test process, before the test's own (`--node-arg=--import=<hook>`,
//   `--node-arg=--cpu-prof`); repeat it for several.
// - --slow-pages: every page's CPU slowed that many times (Chromium's own throttling), for page and component tests that
//   hold only on a fast machine: `npm test -- <file> --slow-pages 6`.
// - --page: the component tests only (`npm run test:page`); --no-page: every file but them.
// - --component-seconds: how long a process of component files runs, about (default 120).
// - --ungrouped: each component file in a process of its own (it catches a file that leaves state behind for the next
//   one in its group); --serial: one process at a time, each file whole, nothing grouped or moved to the slow lane.
// - --concurrency (or PI_ROAM_TEST_CONCURRENCY), --browser-concurrency, --heavy-concurrency: override the counts
//   `concurrencyFor` picks from this machine's CPUs (as this process may use them) and memory.
// - --shard: the i-th of n parts of the files (from 1), each file in one part: a run spread over n machines.
// - --changed (with browser tests asked for): run the browser files the change needs (`test-changes.ts`): every one
//   for the base, Chord, Durable, browser harness, runner or Pi Roam's dependencies, else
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

import { type ChildProcess, fork, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
	appendFileSync,
	closeSync,
	existsSync,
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
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, stripVTControlCharacters } from "node:util";
import { chromiumPath } from "../src/api/v1/testing/chromium-path.ts";
import { installedProblems } from "../src/npm-lock.ts";
import { browserSelection, changedFiles } from "./test-changes.ts";
import {
	COMPONENT_FILES,
	COMPONENT_SECONDS,
	type Concurrency,
	componentJobs,
	componentSeconds,
	concurrencyFor,
	estimated,
	type FileTiming,
	fileJobs,
	hasSlowCases,
	isHeavy,
	type Job,
	longestFirst,
	partsIn,
	shardOf,
	shareOf,
	slowJobs,
	TEST_FILES,
	type Timings,
	unitsOf,
} from "./test-plan.ts";
import { endJobLeftovers, GRACE_MS, setTestTemp, signalGroup } from "./test-temp.ts";

const ROAM = fileURLToPath(new URL("..", import.meta.url));
const TIMINGS = join(ROAM, "test", "timings.json");

/** A test file as it was named, from apps/roam. */
function fullPath(file: string): string {
	return resolve(ROAM, file);
}

// Tests over other packages than package-lock.json's fail one by one, late, and say something else.
const [notInstalled] = (await installedProblems(join(ROAM, "..", ".."))).problems;
if (notInstalled !== undefined) {
	console.error(`Pi Roam tests: ${notInstalled}`);
	process.exit(1);
}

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
		"component-seconds": { type: "string", default: `${COMPONENT_SECONDS}` },
		shard: { type: "string" },
		"file-timeout": { type: "string", default: "1800" },
		logs: { type: "string" },
		timings: { type: "string", default: TIMINGS },
		record: { type: "boolean", default: false },
		changed: { type: "boolean", default: false },
		range: { type: "string" },
		name: { type: "string", multiple: true, default: [] },
		shuffle: { type: "string" },
		"node-arg": { type: "string", multiple: true, default: [] },
		"slow-pages": { type: "string" },
	},
});

if (values.record && values.name.length > 0) {
	console.error("Pi Roam tests: --record times whole files, not the cases --name chooses");
	process.exit(2);
}

if (values["slow-pages"] !== undefined) {
	if (!(Number(values["slow-pages"]) >= 1)) {
		console.error(`Pi Roam tests: --slow-pages takes how many times slower (6), not ${values["slow-pages"]}`);
		process.exit(2);
	}
	process.env.PI_ROAM_PAGE_SLOWDOWN = values["slow-pages"];
}

/** What every test process gets before its job's own arguments: the caller's Node arguments, name patterns, order. */
const CALLER_ARGS = [
	...values["node-arg"],
	...values.name.map((name) => `--test-name-pattern=${name}`),
	...(values.shuffle === undefined ? [] : ["--test-randomize", `--test-random-seed=${values.shuffle}`]),
];

/** What makes the one bundle of a run's component files, and what runs a group of them in one process. */
const COMPONENT_BUNDLE = join(ROAM, "scripts", "component-bundle.ts");
const COMPONENT_GROUP = realpathSync(join(ROAM, "scripts", "component-group.ts"));

/**
 * Run a file (or a group's entry) directly: node:test runs it and the spec reporter in the same process. With `--test`
 * Node starts another process and sends its events over a pipe: force exit
 * can drop the last events before the reporter ever sees them, even with `--test-reporter-destination`.
 */
const NODE_TEST = [
	"--conditions=source",
	"--disable-warning=ExperimentalWarning",
	"--test-timeout=120000",
	"--test-force-exit",
	"--test-reporter=spec",
];

const timings: Timings = readTimings(values.timings);
const concurrency = pickConcurrency();
const fileTimeoutMs = Number(values["file-timeout"]) * 1000;
const logs = values.logs ?? mkdtempSync(join(tmpdir(), "pi-roam-test-"));
mkdirSync(logs, { recursive: true });

const { files, browserFiles, componentFiles, slowFiles, heavyFiles } = selectFiles();
const heavyTests = new Set(heavyFiles);
/** Whether the machine can run a page, and whether the page tests were asked for too: they take most of a full run. */
const hasChromium = chromiumPath() !== undefined;
const browserTests = hasChromium && process.env.PI_ROAM_BROWSER_TESTS === "1";
// The serial run and a run of cases by name run each file whole, its slow cases with the rest.
const slowUnits = values.serial || values.name.length > 0 ? [] : slowFiles;
const slow = new Set(fileNames(slowUnits));
const browserRun = browserTests ? selectBrowserFiles() : [];
const leftOut = browserFiles.filter((file) => !browserRun.includes(file));
const slowPool = slowJobs(slowUnits, secondsOf);
const each = values.ungrouped || values.serial ? 0 : Number(values["component-seconds"]);
if (!Number.isFinite(each) || each < 0 || values["component-seconds"].trim() === "") {
	console.error(
		`Pi Roam tests: --component-seconds takes seconds (0: a file each), not ${values["component-seconds"]}`,
	);
	process.exit(2);
}
const componentRun = hasChromium ? selectComponentFiles() : componentFiles;
const componentPool = componentJobs(componentRun, secondsOf, pluginsOf, each);
const pool = longestFirst([
	...componentPool,
	...fileJobs(browserTests ? files : [...files, ...browserFiles], secondsOf, slow, heavyTests),
	// A browser file left out still runs its other cases, its browser cases skipped as without browser tests.
	...fileJobs(browserTests ? leftOut : [], secondsOf, slow, heavyTests).map((job) => ({
		...job,
		withoutBrowser: true as const,
	})),
	...fileJobs(browserRun, secondsOf, slow, heavyTests).map((job) => ({ ...job, browser: true as const })),
]);
// Whatever a plan does with them, each file is in a job, or the run says so: one it left out would pass unseen.
const planned = new Set([...pool, ...slowPool].flatMap((job) => job.files));
const unplanned = fileNames([...files, ...browserFiles, ...componentRun]).filter((file) => !planned.has(file));
if (
	unplanned.length > 0 ||
	(positionals.length > 0 && values.shard === undefined && !values.changed && planned.size === 0)
) {
	console.error(`Pi Roam tests: no job runs ${unplanned.length > 0 ? unplanned.join(", ") : positionals.join(", ")}`);
	process.exit(2);
}
/** How many jobs a file runs as when it is more than one (its slow cases and the rest): recorded once all passed. */
const partCounts = new Map<string, number>();
for (const job of [...pool, ...slowPool]) {
	if (job.partOf !== undefined) partCounts.set(job.partOf, (partCounts.get(job.partOf) ?? 0) + 1);
}

console.log(
	`Pi Roam tests: ${files.length + browserFiles.length} files (${slow.size} with slow cases), ${componentFiles.length} component files; ` +
		`${concurrency.files} at once (browser ${concurrency.browser}, heavy ${concurrency.heavy}); ` +
		`logs in ${logs}`,
);

placeDaemon();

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

/** The file with the bundle of the run's component files, for their jobs, which wait for it; none: each makes its own. */
let bundleMaker: ChildProcess | undefined;
const componentBundle = componentPool.length > 1 ? bundleComponents() : undefined;

const totals = { tests: 0, pass: 0, fail: 0, cancelled: 0, todo: 0 };
const failed: Job[] = [];
const recorded: Record<string, FileTiming> = {};
const partSeconds = new Map<string, number[]>();

// The slow cases beside the pool from the start: they wait out real bounds, idle, so they take no share of it (no more
// of them at once than files).
await Promise.all([
	runPool(slowPool, () => 1 / concurrency.files),
	runPool(pool, (job) => (values.serial ? 1 : shareOf(job, concurrency))),
]);

await endBundle();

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
if (!browserTests) sayNotRun();
// Let stdout drain: a failed job's log can be larger than the pipe to the caller.
process.exitCode = failed.length === 0 ? 0 : 1;

/** Says what a run without browser tests left out, and how to run it: a green run without them is not a whole one. */
function sayNotRun(): void {
	const cases = `the browser cases of ${browserFiles.length} files`;
	const what = [
		...(hasChromium || componentFiles.length === 0 ? [] : [`${componentFiles.length} component test files`]),
		...(browserFiles.length === 0 ? [] : [cases]),
	];
	if (what.length === 0) return;
	const how = hasChromium
		? "ask for them with PI_ROAM_BROWSER_TESTS=1"
		: "this machine has no Chrome or Chromium. Install one (`npx playwright install chromium`) or name its binary in " +
			`CHROMIUM_BIN${browserFiles.length === 0 ? "" : ", and ask for the browser cases with PI_ROAM_BROWSER_TESTS=1"}`;
	console.log(`\nPi Roam tests: NOT RUN: ${what.join(" and ")}: ${how}.`);
}

/**
 * Puts the local pi-env daemon in place when this checkout has none (a fresh worktree, a CI runner): a kept build of the
 * same sources is copied at once, else cargo builds it. When neither works the run says so first and goes on.
 */
function placeDaemon(): void {
	if (process.env.PI_ROAM_PI_ENV_DAEMONS !== undefined) return;
	const env = join(ROAM, "..", "..", "packages", "env");
	const binary = join(env, "daemon", "target", "debug", process.platform === "win32" ? "pi-env.exe" : "pi-env");
	if (existsSync(binary)) return;
	const built = spawnSync(process.execPath, [join(env, "scripts", "build-daemon.mjs")], { encoding: "utf8" });
	if (built.status === 0) return;
	const why = `${built.stderr}`.trim().split("\n").at(-1) ?? "";
	console.log(`Pi Roam tests: no pi-env daemon (${why}): the files that need one fail`);
}

/** The recorded timings at `path`; none when it is missing (every file then counts as unknown: first). */
function readTimings(path: string): Timings {
	try {
		return JSON.parse(readFileSync(path, "utf8")) as Timings;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
		throw error;
	}
}

/** The seconds of a file, or of a part of one (`unitsOf`), as recorded, else estimated from its source. */
function secondsOf(unit: string): number {
	const [file, part] = unit.split(" ") as [string, string?];
	if (part !== undefined) return secondsOf(file) / Number(part.split("/")[1]);
	const recorded = timings[file]?.seconds;
	if (recorded !== undefined) return recorded;
	const source = readFileSync(join(ROAM, file), "utf8");
	if (file.endsWith(".tsx")) return estimated(source, "component");
	return estimated(source, process.env.PI_ROAM_BROWSER_TESTS === "1" && isBrowserFile(source) ? "browser" : "plain");
}

/** The test plugins a component file asks for, as the text its line has. */
function pluginsOf(file: string): string {
	return /^\/\/ roam-test: plugins (.+)$/m.exec(readFileSync(fullPath(file), "utf8"))?.[1] ?? "";
}

/** The files `units` name, each once (a file in parts names several units). */
function fileNames(units: readonly string[]): string[] {
	return [...new Set(units.map((unit) => unit.split(" ")[0]!))];
}

/** Whether a test file's `source` has browser cases: it reads `BROWSER_SKIP` (or PI_ROAM_BROWSER_TESTS itself). */
function isBrowserFile(source: string): boolean {
	return /BROWSER_SKIP|PI_ROAM_BROWSER_TESTS/.test(source);
}

/** The files of `--shard <i>/<n>` among `files`; all of them without it. */
function sharded(files: string[]): string[] {
	if (values.shard === undefined) return files;
	const [, index, count] = /^(\d+)\/(\d+)$/.exec(values.shard) ?? [];
	if (index === undefined || Number(index) < 1 || Number(index) > Number(count)) {
		console.error(`Pi Roam tests: --shard takes <i>/<n>, i from 1 to n, not ${values.shard}`);
		process.exit(2);
	}
	return shardOf(files, secondsOf, Number(index), Number(count));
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
	};
}

/** The files to run: the ones named, else every test file; the browser files and the component tests apart. */
function selectFiles(): {
	files: string[];
	browserFiles: string[];
	componentFiles: string[];
	slowFiles: string[];
	heavyFiles: string[];
} {
	const component = (file: string) => file.endsWith(".tsx");
	const named = positionals.map((file) => relative(ROAM, fullPath(file)));
	const all = sharded(
		named.length > 0
			? named
			: [
					...(values.page ? [] : globSync([...TEST_FILES], { cwd: ROAM })),
					...(values["no-page"] ? [] : globSync([...COMPONENT_FILES], { cwd: ROAM })),
				].flatMap((file) =>
					// The serial run and a run of cases by name run each file whole.
					values.serial || values.name.length > 0 || component(file)
						? [file]
						: unitsOf(file, partsIn(readFileSync(join(ROAM, file), "utf8"))),
				),
	);
	const ts = all.filter((file) => !component(file)).sort();
	const source = new Map(ts.map((unit) => [unit, readFileSync(join(ROAM, unit.split(" ")[0]!), "utf8")]));
	const browser = (file: string): boolean => isBrowserFile(source.get(file) ?? "");
	return {
		files: ts.filter((file) => !browser(file)),
		browserFiles: ts.filter(browser),
		componentFiles: all.filter(component).sort(),
		slowFiles: ts.filter((unit) => hasSlowCases(source.get(unit) ?? "")),
		heavyFiles: fileNames(ts.filter((unit) => isHeavy(source.get(unit) ?? ""))),
	};
}

/** The browser files to run with browser tests. */
function selectBrowserFiles(): string[] {
	const names = needed(fileNames(browserFiles), "browser");
	return browserFiles.filter((unit) => names.has(unit.split(" ")[0]!));
}

/** The component files to run with browser tests. */
function selectComponentFiles(): string[] {
	const names = needed(componentFiles, "component");
	return componentFiles.filter((file) => names.has(file));
}

/** Of the `kind` files `names`, those the change needs with --changed (`test-changes.ts`), printing which and why; else all. */
function needed(names: readonly string[], kind: string): ReadonlySet<string> {
	if (!values.changed) return new Set(names);
	const read = (path: string): string | undefined => {
		try {
			return readFileSync(join(ROAM, path), "utf8");
		} catch {
			return undefined;
		}
	};
	const { files, allExceptLanes } = browserSelection(changedFiles(values.range), names, read);
	console.log(`Pi Roam tests: ${files.size} of ${names.length} ${kind} files:`);
	if (allExceptLanes !== undefined) console.log(`  all ordinary ${kind} files: ${allExceptLanes}`);
	for (const [file, why] of files) {
		if (why !== allExceptLanes) console.log(`  ${file}: ${why}`);
	}
	return new Set(files.keys());
}

/**
 * Runs `jobs` in their order while the running ones' shares of the machine add up to at most 1, the heavy ones at most
 * `concurrency.heavy` at once: whenever one ends, the first jobs that may start do. A job is never passed over for its
 * share: the next one waits until it fits, so a long browser file isn't held back by small files taking each gap.
 */
function runPool(jobs: readonly Job[], share: (job: Job) => number): Promise<void> {
	const pending = [...jobs];
	let taken = 0;
	let heavy = 0;
	return new Promise((resolve) => {
		const next = (): void => {
			for (;;) {
				const at = pending.findIndex((job) => !job.heavy || heavy < concurrency.heavy);
				const job = pending[at];
				if (job === undefined) break;
				// Sums of thirds and twelfths: a hair over 1 is 1.
				if (taken > 0 && taken + share(job) > 1 + 1e-6) return;
				pending.splice(at, 1);
				taken += share(job);
				if (job.heavy) heavy++;
				void runJob(job).then(() => {
					taken -= share(job);
					if (job.heavy) heavy--;
					next();
				});
			}
			if (pending.length === 0 && taken < 1e-6) resolve();
		};
		next();
	});
}

/**
 * Bundles the component files of the run in a process that serves them until this one ends; the file saying where, for its
 * jobs (`handedBundle`). None where they can't be bundled: each job then bundles its own.
 */
function bundleComponents(): Promise<string | undefined> {
	const maker = fork(COMPONENT_BUNDLE, {
		cwd: ROAM,
		execArgv: ["--conditions=source", "--disable-warning=ExperimentalWarning"],
		stdio: ["ignore", "ignore", "inherit", "ipc"],
	});
	bundleMaker = maker;
	// Neither it nor its channel holds the run open.
	maker.unref();
	maker.send(componentRun.map((file) => realpathSync(fullPath(file))));
	return new Promise((resolve) => {
		maker.once("disconnect", () => resolve(undefined));
		maker.once("error", () => resolve(undefined));
		maker.once("message", (bundle) => {
			const path = join(runTemp, "component-bundle.json");
			writeFileSync(path, JSON.stringify(bundle));
			maker.channel?.unref();
			resolve(path);
		});
	});
}

/** Ends the process that serves the bundle: what the run then still has running is a job's leftover. */
async function endBundle(): Promise<void> {
	await componentBundle;
	// Never started, or gone already.
	if (bundleMaker?.pid === undefined || bundleMaker.exitCode !== null || bundleMaker.signalCode !== null) return;
	const ended = once(bundleMaker, "exit");
	bundleMaker.ref();
	if (bundleMaker.connected) bundleMaker.disconnect();
	await ended;
}

/** Runs one job's process; counts its totals, records its timing when it passed, keeps it among the failed if not. */
async function runJob(job: Job): Promise<void> {
	const bundle = job.components ? await componentBundle : undefined;
	return new Promise((resolve) => {
		const start = performance.now();
		// Marks everything the job starts, also what leaves its process group (Linux reads it back after a timeout): a
		// name under the run's folder, unique among every run's jobs (no folder of that name is made).
		const marker = join(runTemp, `job-${++jobCount}`);
		const env: NodeJS.ProcessEnv = {
			...process.env,
			PI_ROAM_TEST_JOB: marker,
			PI_ROAM_COMPONENT_BUNDLE: bundle,
		};
		if (job.withoutBrowser) delete env.PI_ROAM_BROWSER_TESTS;
		const paths = job.files.map((file) => realpathSync(fullPath(file)));
		if (job.components) env.PI_ROAM_TEST_GROUP = JSON.stringify(paths);
		if (job.part !== undefined) env.PI_ROAM_TEST_PART = job.part;
		const entry = job.components ? COMPONENT_GROUP : paths[0]!;
		env.PI_ROAM_TEST_ENTRY = entry;
		// Node writes stdout and stderr synchronously to a regular file. A pipe can still have writes queued
		// when --test-force-exit ends the process, losing the end of the report.
		const log = logOf(job);
		const fd = openSync(log, "w");
		const child = spawn(process.execPath, [...NODE_TEST, ...CALLER_ARGS, ...job.args, entry], {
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
 * both passed; each file's of a group of component tests, by its log.
 */
function note(job: Job, seconds: number): void {
	if (job.components) {
		// Skipped, they took no time worth keeping.
		if (!browserTests) return;
		for (const [file, its] of componentSeconds(stripVTControlCharacters(readFileSync(logOf(job), "utf8"))))
			recorded[file] = { seconds: Math.round(its * 10) / 10 };
		return;
	}
	const file = job.files[0]!;
	if (job.partOf === undefined) {
		recorded[file] = { seconds: Math.round(seconds * 10) / 10 };
		return;
	}
	// A shard has some of its parts only.
	if (job.part !== undefined && values.shard !== undefined) return;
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
	return join(logs, `${job.name.replaceAll("/", "__")}.log`);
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
