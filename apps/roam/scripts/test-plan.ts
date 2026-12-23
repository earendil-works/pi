// The plan of a test run (`scripts/test.ts`, `npm test`): which processes run which test files, in what order, and how
// many at once. Pure: it reads the recorded timings (`test/timings.json`, this checkout's own, not in git) and the
// machine's size, and answers jobs.
// - Longest first: the longest jobs start first, by the seconds recorded for each file, else by an estimate from its
//   source (`estimated`), so no long file starts last and holds the run alone.
// - One pool: a job takes its share of the machine (`shareOf`: a browser file more than another), so browser files
//   start with the rest and no kind of file waits for another's last one.
// - Shards (`shardOf`): a run split over several machines, each file in one shard, the shards about as long.
// - Page stand-ins grouped: the `*.test.tsx` files are packed into groups, each one process
//   (`stand-in-group.ts`: a suite per file), so their module graph (jsdom, React, the register's compiles) loads once per group instead
//   of once per file (measured 2026-12-14: 569 CPU-s to 151 for the 157 files).
// - Component tests in groups too (`componentJobs`): the `*.test.tsx` files that run in a page, so that their bundle, their
//   Chromium and their server start once for several (`component-group.ts`); they count as browser files.
// - Heavy files (a line `// roam-test: heavy` in the file: end-to-end files that launch a copy of Pi Roam or apply with
//   builds) run at most a few at once inside their pool.
// - Files in parts (a line `// roam-test: parts <n>`): a file of many long cases alike runs as n jobs, each making the
//   cases of its part (`test/test-part.ts`), so no single file is a run's floor.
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

/** The page stand-ins' and the component tests' files a whole run takes (globs relative to apps/roam). */
export const PAGE_FILES = ["test/*.test.tsx", "test/things/*.test.tsx", "plugins/*/test/*.test.tsx"] as const;

/** One process of a run: what it runs, its extra arguments, its estimated seconds and whether it counts as heavy. */
export type Job = {
	/** The job's name in the output and its log's: the file, `<file>.slow`, or `group-<i>`. */
	readonly name: string;
	/** The files it runs: one, or a group's. */
	readonly files: readonly string[];
	/** The file whose slow cases, or whose other cases, it runs (its result is the file's with the other job's). */
	readonly partOf?: string;
	/** What runs its files in one process, each in a suite of its own: `stand-in-group.ts`, `component-group.ts`. */
	readonly group?: "stand-ins" | "components";
	/** The part of its file it runs, `<i>/<n>` (a file in parts). */
	readonly part?: string;
	/** Arguments before the files: the slow cases' name or skip pattern. */
	readonly args: readonly string[];
	readonly seconds: number;
	readonly heavy: boolean;
	/** Whether it runs browser cases: its Chromium takes CPU and memory beside its own. */
	readonly browser?: true;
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

/** The part of the machine `job` takes while it runs: the pool starts jobs while their parts add up to at most 1. */
export function shareOf(job: Job, { files, browser }: Concurrency): number {
	return 1 / (job.browser === true ? browser : files);
}

/**
 * A test file's seconds guessed from its `source`: a few for its process, then its cases, a browser case the most (it
 * loads a page). Only the order and the shards lean on it, so a rough guess does; a recorded timing replaces it.
 */
export function estimated(source: string, kind: "plain" | "browser" | "component"): number {
	const cases = source.match(/\b(?:it|test)(?:\.\w+)?\(/g)?.length ?? 0;
	// A component file shares its process's start with its group.
	return kind === "component" ? cases * 0.5 : 2 + cases * (kind === "browser" ? 4 : 0.5);
}

/**
 * Shard `index` (from 1) of `count` of `files`: every file in exactly one shard, also when two machines plan it apart
 * (it depends on the files and `secondsOf` alone), the shards about as long.
 */
export function shardOf(
	files: readonly string[],
	secondsOf: (file: string) => number,
	index: number,
	count: number,
): string[] {
	const items = [...files].sort().map((file) => ({ item: file, seconds: secondsOf(file) }));
	const bins = Array.from({ length: count }, () => ({ items: [] as string[], seconds: 0 }));
	packInto(bins, items);
	return bins[index - 1]!.items.sort();
}

/** A slow case's title, as a test-name pattern: it ends in " (slow)". */
export const SLOW = "\\(slow\\)$";

/** Whether a test file's `source` marks it heavy: a line `// roam-test: heavy` (with its reason after it). */
export function isHeavy(source: string): boolean {
	return /^\/\/ roam-test: heavy\b/m.test(source);
}

/** How many jobs a test file's `source` asks for: a line `// roam-test: parts <n>`, else 1. */
export function partsIn(source: string): number {
	return Number(/^\/\/ roam-test: parts (\d+)\b/m.exec(source)?.[1] ?? 1);
}

/** A file, or one part of it, as the shards and the jobs name it: `<file>` or `<file> <i>/<n>`. */
export function unitsOf(file: string, parts: number): string[] {
	return parts === 1 ? [file] : Array.from({ length: parts }, (_, i) => `${file} ${i + 1}/${parts}`);
}

/** Whether a test file's `source` has a slow case: a title, a string literal, ending in "(slow)". */
export function hasSlowCases(source: string): boolean {
	return /\(slow\)["'`]/.test(source);
}

/**
 * The jobs running `files` (or parts of files, `unitsOf`) one process each, longest first; a file of `slow` without its slow cases, which `slowJobs`
 * runs; a file of `heavy` counts against the pool's heavy bound.
 */
export function fileJobs(
	files: readonly string[],
	secondsOf: (file: string) => number,
	slow: ReadonlySet<string> = new Set(),
	heavy: ReadonlySet<string> = new Set(),
): Job[] {
	return longestFirst(
		files.map((unit) => {
			const [file, part] = unit.split(" ") as [string, string?];
			return {
				name: part === undefined ? file : `${file}.${part.replace("/", "-of-")}`,
				files: [file],
				...(slow.has(file) || part !== undefined ? { partOf: file } : {}),
				...(part === undefined ? {} : { part }),
				args: slow.has(file) ? [`--test-skip-pattern=${SLOW}`] : [],
				seconds: secondsOf(unit),
				heavy: heavy.has(file),
			};
		}),
	);
}

/** The slow lane's jobs: the slow cases of each file, or part of one (`unitsOf`), one process each. */
export function slowJobs(units: readonly string[], secondsOf: (file: string) => number): Job[] {
	return longestFirst(
		units.map((unit) => {
			const [job] = fileJobs([unit], secondsOf);
			// Its file's seconds count its slow cases too: started first, a slow lane never ends a run late.
			return { ...job!, name: `${job!.name}.slow`, partOf: job!.files[0]!, args: [`--test-name-pattern=${SLOW}`] };
		}),
	);
}

/** The jobs running `files` in `count` groups of one process each, packed longest first, longest group first. */
export function groupJobs(files: readonly string[], secondsOf: (file: string) => number, count: number): Job[] {
	const bins = pack(
		files.map((file) => ({ item: file, seconds: secondsOf(file) })),
		count,
	);
	return longestFirst(
		bins.map((bin, i) => ({
			name: `group-${i + 1}`,
			files: bin.items,
			args: [],
			group: "stand-ins" as const,
			seconds: bin.seconds,
			heavy: false,
		})),
	);
}

/**
 * How long a process of component tests runs at most, about, in seconds: its start costs 20 CPU-seconds and 10 s whatever
 * it runs, a case 0.25 and 0.4 (testing.md, "Component tests grouped"), and no job may be a run's floor.
 */
export const COMPONENT_SECONDS = 120;

/**
 * The jobs running component test files `files`, about `most` seconds each: those whose server has the same plugins
 * (`pluginsOf`) together, as each change of plugins costs a server. One a file with `most` 0.
 */
export function componentJobs(
	files: readonly string[],
	secondsOf: (file: string) => number,
	pluginsOf: (file: string) => string,
	most: number = COMPONENT_SECONDS,
): Job[] {
	const ordered = files
		.map((file) => ({ file, plugins: pluginsOf(file), seconds: secondsOf(file) }))
		.sort((a, b) => (a.plugins === b.plugins ? compare(a.file, b.file) : compare(a.plugins, b.plugins)));
	const whole = ordered.reduce((sum, { seconds }) => sum + seconds, 0);
	const share = most === 0 ? 0 : whole / Math.ceil(whole / most);
	const groups: { readonly files: string[]; seconds: number }[] = [];
	let before = 0;
	let last = -1;
	for (const { file, seconds } of ordered) {
		// By where its middle falls in the whole: the groups come out about as long as each other.
		const at = share === 0 ? last + 1 : Math.floor((before + seconds / 2) / share);
		if (at !== last) groups.push({ files: [], seconds: 0 });
		const group = groups.at(-1)!;
		group.files.push(file);
		group.seconds += seconds;
		before += seconds;
		last = at;
	}
	return longestFirst(
		groups.map((group, i) => ({
			name: `components-${i + 1}`,
			files: group.files,
			args: [],
			group: "components" as const,
			seconds: group.seconds,
			heavy: false,
			browser: true as const,
		})),
	);
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The seconds of each component file a job ran, from its `log` as the spec reporter writes it (a suite a file, at the
 * margin), its process's start shared among them.
 */
export function componentSeconds(log: string): ReadonlyMap<string, number> {
	const suites = [...log.split("failing tests:")[0]!.matchAll(/^[✔✖] (\S+\.test\.tsx) \(([\d.]+)ms\)$/gm)];
	const each = suites.map(([, file, ms]) => [file!, Number(ms) / 1000] as const);
	const whole = Number(/^ℹ duration_ms ([\d.]+)$/m.exec(log)?.[1] ?? 0) / 1000;
	const start = Math.max(0, whole - each.reduce((sum, [, seconds]) => sum + seconds, 0)) / Math.max(1, each.length);
	return new Map(each.map(([file, seconds]) => [file, seconds + start]));
}

/** `items` packed into `count` bins, each item into the lightest bin, the longest items first. */
function pack<T>(items: readonly { item: T; seconds: number }[], count: number): { items: T[]; seconds: number }[] {
	const bins = Array.from({ length: count }, () => ({ items: [] as T[], seconds: 0 }));
	packInto(bins, items);
	return bins.filter((bin) => bin.items.length > 0);
}

/** Adds `items` to `bins`, the longest first, each into the lightest bin (of equal ones the first). */
function packInto<T>(bins: { items: T[]; seconds: number }[], items: readonly { item: T; seconds: number }[]): void {
	for (const { item, seconds } of [...items].sort((a, b) => b.seconds - a.seconds)) {
		const lightest = bins.reduce((min, bin) => (bin.seconds < min.seconds ? bin : min));
		lightest.items.push(item);
		lightest.seconds += seconds;
	}
}

/** `jobs` longest first. */
export function longestFirst(jobs: Job[]): Job[] {
	return jobs.sort((a, b) => b.seconds - a.seconds);
}
