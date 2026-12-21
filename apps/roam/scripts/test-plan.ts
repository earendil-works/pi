// The plan of a test run (`scripts/test.ts`, `npm test`): which processes run which test files, in what order, and how
// many at once. Pure: it reads the recorded timings (`test/timings.json`, this checkout's own, not in git) and the
// machine's size, and answers jobs.
// - Longest first: a pool starts its longest jobs first, by the seconds recorded for each file (a file with none first:
//   it may be long), so no long file starts last and holds the run alone.
// - Page stand-ins grouped: the `*.test.tsx` files are packed into groups, each one process with
//   `--test-isolation=none`, so their module graph (jsdom, React, the register's compiles) loads once per group instead
//   of once per file (measured 2026-12-14: 569 CPU-s to 151 for the 157 files).
// - Heavy files (a line `// roam-test: heavy` in the file: end-to-end files that launch a copy of Pi Roam or apply with
//   builds) run at most a few at once inside their pool.
// - Slow cases (a title ending in " (slow)": a case that waits out a real product bound, testing.md rule 3) run in a
//   lane of their own that starts with the run, one job per file (`--test-name-pattern`), beside the pools; the rest of
//   their file skips them (`--test-skip-pattern`). Their waits are idle time, so they never lengthen the run.

/** What `test/timings.json` keeps for a test file: its seconds. */
export type FileTiming = { readonly seconds: number };

/** The recorded timings, by file path relative to apps/roam (stand-ins with their `./`). */
export type Timings = Readonly<Record<string, FileTiming>>;

/** The `node:test` files a whole run takes (globs relative to apps/roam). */
export const TEST_FILES = [
	"test/*.test.ts",
	"test/things/*.test.ts",
	"test/plugin-sources/*.test.ts",
	"test/config/*.test.ts",
	"plugins/*/test/*.test.ts",
] as const;

/** The page stand-ins' files a whole run takes (globs relative to apps/roam). */
export const STAND_IN_FILES = ["test/*.test.tsx", "test/things/*.test.tsx", "plugins/*/test/*.test.tsx"] as const;

/** One process of a run: what it runs, its extra arguments, its estimated seconds and whether it counts as heavy. */
export type Job = {
	/** The job's name in the output and its log's: the file, `<file>.slow`, or `group-<i>`. */
	readonly name: string;
	/** The files it runs: one, or a group's. */
	readonly files: readonly string[];
	/** The file whose slow cases, or whose other cases, it runs (its result is the file's with the other job's). */
	readonly partOf?: string;
	/** Arguments before the files: the slow cases' name or skip pattern, `--test-isolation=none`. */
	readonly args: readonly string[];
	readonly seconds: number | undefined;
	readonly heavy: boolean;
	/** Runs without browser tests asked for (a browser file a `--changed` run leaves out: its other cases still run). */
	readonly withoutBrowser?: true;
};

/** How many processes a run starts at once in each pool. */
export type Concurrency = {
	readonly files: number;
	readonly browser: number;
	readonly heavy: number;
	readonly groups: number;
};

const GIB = 1024 ** 3;

/**
 * The concurrency for a machine of `cpus` logical CPUs and `memory` bytes. A test file's process uses about two CPUs
 * at its busiest (its server, workers and esbuild) and up to 1.5 GiB; a browser file's adds its Chromium. Measured on a
 * 32-thread machine (2026-12-14): 12 files at once on 24 CPUs ran fastest; 16 and 24 only made each file slower.
 */
export function concurrencyFor(cpus: number, memory: number): Concurrency {
	const files = Math.max(1, Math.min(Math.floor(cpus / 2), Math.floor(memory / (1.5 * GIB))));
	return {
		files,
		browser: Math.max(1, Math.min(Math.floor(cpus / 3), Math.floor(memory / (2.5 * GIB)))),
		heavy: Math.max(1, Math.floor(cpus / 12)),
		groups: Math.max(1, Math.min(6, Math.floor(cpus / 4))),
	};
}

/** A slow case's title, as a test-name pattern: it ends in " (slow)". */
export const SLOW = "\\(slow\\)$";

/** Whether a test file's `source` marks it heavy: a line `// roam-test: heavy` (with its reason after it). */
export function isHeavy(source: string): boolean {
	return /^\/\/ roam-test: heavy\b/m.test(source);
}

/** Whether a test file's `source` has a slow case: a title, a string literal, ending in "(slow)". */
export function hasSlowCases(source: string): boolean {
	return /\(slow\)["'`]/.test(source);
}

/**
 * The jobs running `files` one process each, longest first; a file of `slow` without its slow cases, which `slowJobs`
 * runs; a file of `heavy` counts against the pool's heavy bound.
 */
export function fileJobs(
	files: readonly string[],
	timings: Timings,
	slow: ReadonlySet<string> = new Set(),
	heavy: ReadonlySet<string> = new Set(),
): Job[] {
	return longestFirst(
		files.map((file) => ({
			name: file,
			files: [file],
			...(slow.has(file) ? { partOf: file, args: [`--test-skip-pattern=${SLOW}`] } : { args: [] }),
			seconds: timings[file]?.seconds,
			heavy: heavy.has(file),
		})),
	);
}

/** The slow lane's jobs: each file's slow cases, one process per file. */
export function slowJobs(files: readonly string[], timings: Timings): Job[] {
	return longestFirst(
		files.map((file) => ({
			name: `${file}.slow`,
			files: [file],
			partOf: file,
			args: [`--test-name-pattern=${SLOW}`],
			// Its file's seconds count its slow cases too: started first, a slow lane never ends a run late.
			seconds: timings[file]?.seconds,
			heavy: false,
		})),
	);
}

/** The jobs running `files` in `count` groups of one process each, packed longest first, longest group first. */
export function groupJobs(files: readonly string[], timings: Timings, count: number): Job[] {
	const estimate = (file: string): number => timings[file]?.seconds ?? DEFAULT_SECONDS;
	const bins = pack(
		files.map((file) => ({ item: file, seconds: estimate(file) })),
		count,
	);
	return longestFirst(
		bins.map((bin, i) => ({
			name: `group-${i + 1}`,
			files: bin.items,
			args: ["--test", "--test-isolation=none"],
			seconds: bin.seconds,
			heavy: false,
		})),
	);
}

/** What an unknown file counts as when it is packed into a group. */
const DEFAULT_SECONDS = 5;

/** `items` packed into `count` bins, each item into the lightest bin, the longest items first. */
function pack<T>(items: readonly { item: T; seconds: number }[], count: number): { items: T[]; seconds: number }[] {
	const bins = Array.from({ length: count }, () => ({ items: [] as T[], seconds: 0 }));
	for (const { item, seconds } of [...items].sort((a, b) => b.seconds - a.seconds)) {
		const lightest = bins.reduce((min, bin) => (bin.seconds < min.seconds ? bin : min));
		lightest.items.push(item);
		lightest.seconds += seconds;
	}
	return bins.filter((bin) => bin.items.length > 0);
}

/** `jobs` longest first; a job with no estimate first of all. */
function longestFirst(jobs: Job[]): Job[] {
	return jobs.sort((a, b) => (b.seconds ?? Number.POSITIVE_INFINITY) - (a.seconds ?? Number.POSITIVE_INFINITY));
}
