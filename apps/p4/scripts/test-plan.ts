// The plan of a test run (`scripts/test.ts`, `npm test`): which processes run which test files, in what order, and how
// many at once. Pure: it reads the recorded timings (`test/timings.json`, this checkout's own, not in git) and the
// machine's size, and answers jobs.
// - Longest first: a pool starts its longest jobs first, by the seconds recorded for each file (a file with none first:
//   it may be long), so no long file starts last and holds the run alone.
// - A long file split: a file recorded longer than the split bound runs as several processes at once, each a share of
//   its cases chosen by name (`partsOf`: its top-level tests and suites, a suite longer than a share taken apart into
//   its children). Shard 2 and later name their parts (`--test-name-pattern`); shard 1 skips every part the others run
//   (`--test-skip-pattern`), so a case added since the parts were recorded still runs, in shard 1, and every case runs
//   once: Node matches a pattern against a test's own name and runs or skips its descendants with it.
// - Page stand-ins grouped: the `*.test.tsx` files are packed into groups, each one process with
//   `--test-isolation=none`, so their module graph (jsdom, React, the register's compiles) loads once per group instead
//   of once per file (measured 2026-12-14: 569 CPU-s to 151 for the 157 files).
// - Heavy files (a line `// p4-test: heavy` in the file: end-to-end files that launch a copy of p4 or apply with
//   builds) run at most a few at once inside their pool.
// - Slow cases (a title ending in " (slow)": a case that waits out a real product bound, testing.md rule 3) run in a
//   lane of their own that starts with the run, one job per file (`--test-name-pattern`), beside the pools; the rest of
//   their file skips them (`--test-skip-pattern`). Their waits are idle time, so they never lengthen the run.

/** What `test/timings.json` keeps for a test file: its seconds and its parts' seconds. */
export type FileTiming = { readonly seconds: number; readonly parts?: Parts };

/** A file's top-level tests and suites by name: each one's seconds, a suite's own children's by name. */
export type Parts = Readonly<Record<string, Part>>;

/** One top-level test or suite: its seconds, and a suite's children's. */
export type Part = { readonly seconds: number; readonly children?: Readonly<Record<string, number>> };

/** The recorded timings, by file path relative to apps/p4 (stand-ins with their `./`). */
export type Timings = Readonly<Record<string, FileTiming>>;

/** One process of a run: what it runs, its extra arguments, its estimated seconds and whether it counts as heavy. */
export type Job = {
	/** The job's name in the output and its log's: the file, `<file>.shard-<i>`, or `group-<i>`. */
	readonly name: string;
	/** The files it runs: one, or a group's. */
	readonly files: readonly string[];
	/** The file a shard is of (its result is the file's with its other shards'), else undefined. */
	readonly shardOf?: string;
	/** Arguments before the files: a name or skip pattern, `--test-isolation=none`. */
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

/** Whether a test file's `source` marks it heavy: a line `// p4-test: heavy` (with its reason after it). */
export function isHeavy(source: string): boolean {
	return /^\/\/ p4-test: heavy\b/m.test(source);
}

/** Whether a test file's `source` has a slow case: a title, a string literal, ending in "(slow)". */
export function hasSlowCases(source: string): boolean {
	return /\(slow\)["'`]/.test(source);
}

/**
 * The jobs running `files` one process each (a long one split), longest first; a file of `slow` without its slow cases,
 * which `slowJobs` runs; a file of `heavy` counts against the pool's heavy bound.
 */
export function fileJobs(
	files: readonly string[],
	timings: Timings,
	splitAbove: number,
	slow: ReadonlySet<string> = new Set(),
	heavy: ReadonlySet<string> = new Set(),
): Job[] {
	return longestFirst(
		files.flatMap((file) => shards(file, timings[file], splitAbove, slow.has(file), heavy.has(file))),
	);
}

/** The slow lane's jobs: each file's slow cases, one process per file. */
export function slowJobs(files: readonly string[], timings: Timings): Job[] {
	return longestFirst(
		files.map((file) => ({
			name: `${file}.slow`,
			files: [file],
			shardOf: file,
			args: [`--test-name-pattern=${SLOW}`],
			seconds: slowSeconds(timings[file]?.parts),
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
			args: ["--test-isolation=none"],
			seconds: bin.seconds,
			heavy: false,
		})),
	);
}

/**
 * The seconds from which a file's parts are recorded: a shorter file is never split at the default bound (60 s), and
 * the timings file stays small.
 */
export const PARTS_FROM = 30;

/** The most processes one file is split into: each runs the file's hooks and loads its modules again. */
const MAX_SHARDS = 6;

/** What an unknown file counts as when it is packed into a group. */
const DEFAULT_SECONDS = 5;

/**
 * `file`'s jobs: one, or its shards when its cases are recorded longer than `splitAbove` and its parts allow two or
 * more. With `withoutSlow`, every job skips the file's slow cases (each is then one of the file's shards, with its slow
 * job).
 */
function shards(
	file: string,
	timing: FileTiming | undefined,
	splitAbove: number,
	withoutSlow: boolean,
	heavy: boolean,
): Job[] {
	const slowArgs = withoutSlow ? [`--test-skip-pattern=${SLOW}`] : [];
	const ofFile = withoutSlow ? { shardOf: file } : {};
	const seconds = timing === undefined ? undefined : timing.seconds - slowSeconds(timing.parts);
	const whole: Job[] = [{ name: file, files: [file], ...ofFile, args: slowArgs, seconds, heavy }];
	if (timing?.parts === undefined || seconds === undefined || seconds <= splitAbove) return whole;
	const wanted = Math.min(MAX_SHARDS, Math.ceil(seconds / splitAbove));
	const share = seconds / wanted;
	// A suite longer than a share is taken apart into its children; slow cases are the slow lane's.
	const pieces = Object.entries(timing.parts).flatMap(([name, part]) => {
		if (isSlow(name)) return [];
		if (part.children === undefined || part.seconds <= share) {
			return [{ item: name, seconds: part.seconds - slowSeconds({ [name]: part }) }];
		}
		return Object.entries(part.children)
			.filter(([child]) => !isSlow(child))
			.map(([child, childSeconds]) => ({ item: child, seconds: childSeconds }));
	});
	const bins = pack(pieces, Math.min(wanted, pieces.length));
	if (bins.length < 2) return whole;
	const others = bins.slice(1).flatMap((bin) => bin.items);
	return bins.map((bin, i) => ({
		name: `${file}.shard-${i + 1}`,
		files: [file],
		shardOf: file,
		args: [
			i === 0 ? `--test-skip-pattern=${exactly(others)}` : `--test-name-pattern=${exactly(bin.items)}`,
			...slowArgs,
		],
		seconds: bin.seconds,
		heavy,
	}));
}

/** Whether a test's name marks it slow. */
function isSlow(name: string): boolean {
	return name.endsWith("(slow)");
}

/** The seconds `parts` record for slow cases: top-level ones and suites' slow children. */
function slowSeconds(parts: Parts | undefined): number {
	let seconds = 0;
	for (const [name, part] of Object.entries(parts ?? {})) {
		if (isSlow(name)) seconds += part.seconds;
		else
			for (const [child, childSeconds] of Object.entries(part.children ?? {}))
				if (isSlow(child)) seconds += childSeconds;
	}
	return seconds;
}

/** A regular expression matching exactly the names `names`, as Node matches a pattern against a test's own name. */
export function exactly(names: readonly string[]): string {
	return `^(?:${names.map((name) => name.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")).join("|")})$`;
}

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

/**
 * The parts Node's spec reporter `output` shows passing: each top-level test or suite with its seconds, a suite with
 * its own children's (they print before the suite's own line, two spaces in).
 */
export function partsOf(output: string): Parts {
	const parts: Record<string, Part> = {};
	let children: Record<string, number> = {};
	for (const line of output.split("\n")) {
		const passed = /^( *)✔ (.+) \(([\d.]+)ms\)(?: # .*)?$/.exec(line);
		if (passed === null) continue;
		const [, indent, name, ms] = passed;
		const seconds = Math.round(Number(ms) / 100) / 10;
		if (indent.length === 2) children[name] = seconds;
		if (indent.length !== 0) continue;
		parts[name] = Object.keys(children).length === 0 ? { seconds } : { seconds, children };
		children = {};
	}
	return parts;
}

/**
 * One file's parts from its shards' outputs: a suite whose children ran in several shards sums its seconds (its hooks
 * counted in each) and keeps every child.
 */
export function mergeParts(all: readonly Parts[]): Parts {
	const merged: Record<string, Part> = {};
	for (const parts of all) {
		for (const [name, part] of Object.entries(parts)) {
			const before = merged[name];
			if (before === undefined) {
				merged[name] = part;
				continue;
			}
			const children = { ...before.children, ...part.children };
			const seconds = Math.round((before.seconds + part.seconds) * 10) / 10;
			merged[name] = Object.keys(children).length === 0 ? { seconds } : { seconds, children };
		}
	}
	return merged;
}
