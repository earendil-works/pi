// The test runner's plan (`scripts/test-plan.ts`): the concurrency a machine gets, longest first, a long file split by
// its cases' names so every case runs exactly once, the stand-ins packed into groups, and the parts read back from
// Node's spec reporter; and the runner's facet build cache (`scripts/test.ts`): a folder made for the run and removed
// at its end, also when a job fails, its log can't be written or its process can't start; one the caller names kept.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	concurrencyFor,
	exactly,
	fileJobs,
	groupJobs,
	hasSlowCases,
	isHeavy,
	mergeParts,
	partsOf,
	SLOW,
	slowJobs,
	type Timings,
} from "../scripts/test-plan.ts";

const GIB = 1024 ** 3;

/** A slow case's title suffix, spelled so that this file's own source has no slow case for the runner to find. */
const SLOW_SUFFIX = `(${"slow"})`;

describe("the concurrency", () => {
	it("takes half the CPUs for test files, a third for browser files, bounded by memory", () => {
		assert.deepEqual(concurrencyFor(24, 64 * GIB), { files: 12, browser: 8, heavy: 2, groups: 6 });
		assert.deepEqual(concurrencyFor(8, 16 * GIB), { files: 4, browser: 2, heavy: 1, groups: 2 });
		assert.deepEqual(concurrencyFor(32, 8 * GIB), { files: 5, browser: 3, heavy: 2, groups: 6 });
		assert.deepEqual(concurrencyFor(1, 1 * GIB), { files: 1, browser: 1, heavy: 1, groups: 1 });
	});
});

describe("the files' jobs", () => {
	const timings: Timings = {
		"short.test.ts": { seconds: 2 },
		"long.test.ts": {
			seconds: 90,
			parts: {
				a: { seconds: 40, children: { "a 1": 20, "a 2": 20 } },
				"b (x)": { seconds: 30 },
				c: { seconds: 20 },
			},
		},
		"heavy.test.ts": { seconds: 50 },
	};

	it("runs an unknown file first, then the longest", () => {
		const jobs = fileJobs(
			["short.test.ts", "new.test.ts", "heavy.test.ts"],
			timings,
			60,
			new Set(),
			new Set(["heavy.test.ts"]),
		);
		assert.deepEqual(
			jobs.map((job) => [job.name, job.heavy]),
			[
				["new.test.ts", false],
				["heavy.test.ts", true],
				["short.test.ts", false],
			],
		);
	});

	it("splits a file recorded past the bound: the first shard skips what the others name", () => {
		const jobs = fileJobs(["long.test.ts"], timings, 30);
		// 90 s past 30 s: three shards of about 30 s; suite a (40 s) is longer than a share, so its children go apart.
		// Packed longest first into the lightest shard: [b (x)], [a 1, c], [a 2]; run longest first.
		assert.deepEqual(
			jobs.map((job) => [job.name, job.args, job.seconds]),
			[
				["long.test.ts.shard-2", ["--test-name-pattern=^(?:a 1|c)$"], 40],
				["long.test.ts.shard-1", ["--test-skip-pattern=^(?:a 1|c|a 2)$"], 30],
				["long.test.ts.shard-3", ["--test-name-pattern=^(?:a 2)$"], 20],
			],
		);
		assert.ok(jobs.every((job) => job.shardOf === "long.test.ts" && job.files[0] === "long.test.ts"));
	});

	it("finds a file marked heavy by a line of its own", () => {
		assert.equal(isHeavy("// What it tests.\n// p4-test: heavy (launches a copy of p4)\nimport x from 'y';"), true);
		assert.equal(isHeavy("// What it tests.\nconst note = '// p4-test: heavy';"), false);
	});

	it("keeps a file whole below the bound, or without parts", () => {
		assert.deepEqual(
			fileJobs(["long.test.ts"], timings, 100).map((job) => job.args),
			[[]],
		);
		assert.deepEqual(
			fileJobs(["heavy.test.ts"], timings, 10).map((job) => job.args),
			[[]],
		);
	});
});

describe("slow cases", () => {
	const timings: Timings = {
		"waits.test.ts": {
			seconds: 100,
			parts: {
				[`waits out the bound ${SLOW_SUFFIX}`]: { seconds: 60 },
				s: { seconds: 30, children: { "s 1": 10, [`s 2 ${SLOW_SUFFIX}`]: 20 } },
				t: { seconds: 10 },
			},
		},
	};

	it("finds a title ending in (slow) in a file's source", () => {
		assert.equal(hasSlowCases(`it("waits out the bound ${SLOW_SUFFIX}", async () => {});`), true);
		assert.equal(hasSlowCases(`it(\`a template title waits ${SLOW_SUFFIX}\`, f);`), true);
		assert.equal(hasSlowCases(`it("is quick", f); // not ${SLOW_SUFFIX}`), false);
	});

	it("run in a job of their own per file; the file's other jobs skip them and count only their own seconds", () => {
		const slow = new Set(["waits.test.ts"]);
		assert.deepEqual(
			slowJobs(["waits.test.ts"], timings).map((job) => [job.name, job.args, job.seconds, job.shardOf]),
			[["waits.test.ts.slow", [`--test-name-pattern=${SLOW}`], 80, "waits.test.ts"]],
		);
		// 100 s recorded, 80 of them slow: 20 s left, under the bound, one job.
		assert.deepEqual(
			fileJobs(["waits.test.ts"], timings, 30, slow).map((job) => [job.name, job.args, job.seconds, job.shardOf]),
			[["waits.test.ts", [`--test-skip-pattern=${SLOW}`], 20, "waits.test.ts"]],
		);
		// Split, every shard skips them, and none names a slow case.
		const shards = fileJobs(["waits.test.ts"], timings, 9, slow);
		assert.ok(shards.length >= 2);
		assert.ok(
			shards.every((job) => job.args.at(-1) === `--test-skip-pattern=${SLOW}` && !job.args[0].includes(SLOW_SUFFIX)),
		);
	});
});

describe("a split file under Node", () => {
	it("runs every case exactly once across its shards, a case added since the parts were recorded in the first", () => {
		const dir = mkdtempSync(join(tmpdir(), "p4-test-plan-"));
		try {
			const file = join(dir, "cases.test.mjs");
			writeFileSync(
				file,
				[
					'import { describe, it } from "node:test";',
					'describe("a", () => { it("a 1", () => console.log("RAN a 1")); it("a 2", () => console.log("RAN a 2")); });',
					'describe("b (x)", () => { it("b 1", () => console.log("RAN b 1")); });',
					'it("c", () => console.log("RAN c"));',
					'it("added later", () => console.log("RAN added later"));',
				].join("\n"),
			);
			const jobs = fileJobs([file], timingsOf(file), 30);
			assert.equal(jobs.length, 3);
			// The fixture runs as a test run of its own, not as a child of this one (which would report in Node's wire format).
			const { NODE_TEST_CONTEXT: _, ...env } = process.env;
			const ran = jobs.flatMap((job) =>
				[
					...execFileSync(process.execPath, ["--test", "--test-reporter=spec", ...job.args, file], {
						encoding: "utf8",
						env,
					}).matchAll(/^RAN (.+)$/gm),
				].map((match) => match[1]),
			);
			assert.deepEqual(ran.sort(), ["a 1", "a 2", "added later", "b 1", "c"]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("the run's facet build cache", () => {
	/** How a case's job ends: it passes, its file exits non-zero, its log can't be written, its process can't start. */
	type Ending = "pass" | "file crash" | "log error" | "spawn error";

	/**
	 * Runs the runner (its temporary folder `dir`) on a fixture file that writes the `P4_FACET_CACHE` its job got and
	 * whether it was a folder, ending as `ending` says; with the caller's cache `cache`, or none. Gives the runner's exit
	 * code and output.
	 */
	function runWith(
		dir: string,
		ending: Ending,
		cache: string | undefined,
	): { readonly code: number; readonly output: string } {
		const seen = join(dir, "seen.json");
		const file = join(dir, "cache.test.mjs");
		const code = ending === "file crash" ? 1 : 0;
		writeFileSync(
			file,
			[
				'import { existsSync, writeFileSync } from "node:fs";',
				`writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ seen: process.env.P4_FACET_CACHE, existed: existsSync(process.env.P4_FACET_CACHE) }));`,
				`process.exit(${code});`,
			].join("\n"),
		);
		const logs = join(dir, "logs");
		mkdirSync(logs, { recursive: true });
		// A folder where the job's log goes: its write fails in the runner's own callback.
		if (ending === "log error")
			mkdirSync(join(logs, `${relative(P4, file).replaceAll("/", "__")}.log`), { recursive: true });
		const preload = join(dir, "no-node.mjs");
		writeFileSync(preload, `process.execPath = ${JSON.stringify(join(dir, "missing-node"))};`);
		// The runner's own run, not a child of this one; its temporary folder `dir`, with or without a cache the caller
		// names.
		const { NODE_TEST_CONTEXT: _, P4_FACET_CACHE: __, ...env } = process.env;
		const run = spawnSync(
			process.execPath,
			[
				"--disable-warning=ExperimentalWarning",
				...(ending === "spawn error" ? ["--import", preload] : []),
				RUNNER,
				relative(P4, file),
				"--no-page",
				"--timings",
				join(dir, "timings.json"),
				"--logs",
				logs,
			],
			{
				cwd: P4,
				encoding: "utf8",
				env: { ...env, TMPDIR: dir, ...(cache === undefined ? {} : { P4_FACET_CACHE: cache }) },
			},
		);
		return { code: run.status ?? -1, output: run.stdout + run.stderr };
	}

	/** The facet caches the runner made in `dir` and left. */
	const madeIn = (dir: string): string[] => readdirSync(dir).filter((name) => name.startsWith("p4-facet-cache-"));

	it("gives every job a folder of its own made for the run, removed when it ends; one the caller names is kept", () => {
		const dir = mkdtempSync(join(tmpdir(), "p4-test-plan-"));
		try {
			assert.equal(runWith(dir, "pass", undefined).code, 0);
			const made = JSON.parse(readFileSync(join(dir, "seen.json"), "utf8"));
			assert.equal(made.existed, true);
			assert.equal(existsSync(made.seen), false, "removed at the run's end");
			const named = join(dir, "named-cache");
			mkdirSync(named);
			assert.equal(runWith(dir, "pass", named).code, 0);
			assert.deepEqual(JSON.parse(readFileSync(join(dir, "seen.json"), "utf8")), { seen: named, existed: true });
			assert.equal(existsSync(named), true, "the caller's folder kept");
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	for (const ending of ["file crash", "log error", "spawn error"] as const) {
		it(`removes its own folder and keeps the caller's when a job fails: ${ending}`, () => {
			const dir = mkdtempSync(join(tmpdir(), "p4-test-plan-"));
			try {
				const own = runWith(dir, ending, undefined);
				assert.equal(own.code, 1, own.output);
				if (ending === "spawn error") assert.match(own.output, /ENOENT/);
				if (ending === "log error") assert.match(own.output, /EISDIR/);
				assert.deepEqual(madeIn(dir), []);
				const named = join(dir, "named-cache");
				mkdirSync(named, { recursive: true });
				writeFileSync(join(named, "mine"), "still here");
				assert.equal(runWith(dir, ending, named).code, 1);
				assert.equal(readFileSync(join(named, "mine"), "utf8"), "still here");
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		});
	}
});

/** The runner, and the folder it runs files from. */
const RUNNER = fileURLToPath(new URL("../scripts/test.ts", import.meta.url));
const P4 = fileURLToPath(new URL("..", import.meta.url));

/** Timings for the fixture file: its parts as an earlier run recorded them, before "added later" existed. */
function timingsOf(file: string): Timings {
	return {
		[file]: {
			seconds: 90,
			parts: {
				a: { seconds: 40, children: { "a 1": 20, "a 2": 20 } },
				"b (x)": { seconds: 30 },
				c: { seconds: 20 },
			},
		},
	};
}

describe("the stand-ins' groups", () => {
	it("packs the files longest first into the lightest group, each one process without isolation", () => {
		const timings: Timings = {
			"./a.test.tsx": { seconds: 30 },
			"./b.test.tsx": { seconds: 10 },
			"./c.test.tsx": { seconds: 10 },
		};
		const jobs = groupJobs(["./a.test.tsx", "./b.test.tsx", "./c.test.tsx", "./d.test.tsx"], timings, 2);
		assert.deepEqual(
			jobs.map((job) => [job.files, job.args, job.seconds]),
			[
				[["./a.test.tsx"], ["--test-isolation=none"], 30],
				[["./b.test.tsx", "./c.test.tsx", "./d.test.tsx"], ["--test-isolation=none"], 25],
			],
		);
	});
});

describe("the parts", () => {
	it("reads the top-level tests and suites, and a suite's children, from the spec reporter", () => {
		const output = [
			"▶ a",
			"  ✔ a 1 (1200.5ms)",
			"  ▶ inner",
			"    ✔ deep (5ms)",
			"  ✔ inner (6ms)",
			"✔ a (1300ms)",
			"✔ c (# odd) (40ms) # TODO",
			"✖ failed (3ms)",
			"﹣ skipped (0.1ms) # SKIP",
		].join("\n");
		assert.deepEqual(partsOf(output), {
			a: { seconds: 1.3, children: { "a 1": 1.2, inner: 0 } },
			"c (# odd)": { seconds: 0 },
		});
	});

	it("merges a split suite's shards: seconds summed, every child kept", () => {
		assert.deepEqual(
			mergeParts([
				{ a: { seconds: 2, children: { x: 1 } }, b: { seconds: 1 } },
				{ a: { seconds: 3, children: { y: 2 } } },
			]),
			{ a: { seconds: 5, children: { x: 1, y: 2 } }, b: { seconds: 1 } },
		);
	});

	it("escapes a name's special characters", () => {
		assert.equal(exactly(["a (x)", "b.c*"]), "^(?:a \\(x\\)|b\\.c\\*)$");
	});
});
