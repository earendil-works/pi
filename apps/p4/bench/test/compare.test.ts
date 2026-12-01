// `npm run bench:compare` as a person runs it (`bench/compare/compare.ts`), on fixture directories whose benches record
// through the real result format: planted regressions (an allocation per call, a 5 ms delay, 2 MiB retained per worker
// process) exit 1, confirmed over the reruns, and the same code exits 0; the side going first alternates; `--quick`
// runs 4 rounds and gives the benches their quick counts; every run's JSON is kept; a failed run exits 1, is said at
// once and its bench runs no more while the others complete; a bench whose results are not finite numbers or record a
// metric twice fails; a metric gone from the head and a compare of nothing exit 2; a bench only the head has runs
// alone; a metric a side left out in some rounds fails as incomplete; a row whose rounds disagree is rerun, then
// inconclusive (exit 2); a row regressed in the planned rounds is rerun to confirm it through all the reruns: a dip in
// one rerun does not end the confirmation, not confirmed it passes, left inconclusive it exits 2; `--against p3` runs
// the base with `--app p3`; a second compare of the same head is refused, whatever its temporary directory; SIGTERM
// stops the running bench's group, removes its directory with what the bench wrote there, frees the lock and reports
// nothing; the exit's cleanups remove a run's directory when a process outside the run's group still holds its output;
// a side directory in another project's git repository is prepared as itself; a result file that is not an object fails
// its bench while the others run; on a checkout, an explicit `--head <checkout>/apps/p4` and the default head exclude
// each other (with `--prepare` too, which builds nothing then), and so do an explicit base in the scratch and a ref's
// base.

import assert from "node:assert/strict";
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { access, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { eventually } from "../../test/until.ts";

/** This checkout's `apps/p4`, where the compare runs. */
const APP = fileURLToPath(new URL("../../", import.meta.url));

/** The modules the fixture benches record and read through. */
const RESULT = fileURLToPath(new URL("../support/result.ts", import.meta.url));
const MEMORY = fileURLToPath(new URL("../support/memory.ts", import.meta.url));

/** What a compare printed and how it ended, and the files of the directory where it kept every run's results. */
type Compared = { readonly code: number | null; readonly out: string; readonly kept: readonly string[] };

/** The case's directory, holding its fixture sides. */
let dir: string;

beforeEach(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "p4-bench-compare-")));
	await mkdir(join(dir, "tmp"));
});

/** The environment a compare runs in: its temporary directory (its lock, every run's results) is the case's. */
function env(): NodeJS.ProcessEnv {
	return { ...process.env, TMPDIR: join(dir, "tmp") };
}

afterEach(async () => {
	await rm(dir, { recursive: true, force: true });
});

/** Runs the compare with `args` from this checkout's `apps/p4`, bounded to 3 minutes. */
function compare(...args: string[]): Promise<Compared> {
	return compareIn(env(), args);
}

/** Runs the compare with `args` in the environment `environment`, bounded to 3 minutes. */
async function compareIn(environment: NodeJS.ProcessEnv, args: readonly string[]): Promise<Compared> {
	const { code, out } = await new Promise<{ code: number | null; out: string }>((resolve) => {
		const flags = ["--conditions=source", "--disable-warning=ExperimentalWarning"];
		execFile(
			process.execPath,
			[...flags, join(APP, "bench", "compare", "compare.ts"), ...args],
			{ cwd: APP, env: environment, timeout: 180_000 },
			(error, stdout, stderr) =>
				resolve({ code: error === null ? 0 : (error.code as number), out: stdout + stderr }),
		);
	});
	const keptDir = /^every run's results: (.+)$/m.exec(out)?.[1];
	if (keptDir === undefined) return { code, out, kept: [] };
	return { code, out, kept: (await readdir(keptDir)).toSorted() };
}

/** A fixture `apps/p4` directory `name` in the case's directory, with `benches` (name to source). */
async function side(name: string, benches: Record<string, string>): Promise<string> {
	const root = join(dir, name);
	await mkdir(join(root, "bench"), { recursive: true });
	for (const [bench, source] of Object.entries(benches)) await writeFile(join(root, "bench", `${bench}.ts`), source);
	return root;
}

/** What a planted bench does more than the base's. */
type Plants = { readonly delayMs: number; readonly allocate: boolean; readonly retainMib: number };

/** No plant: the base's code. */
const NONE: Plants = { delayMs: 0, allocate: false, retainMib: 0 };

/**
 * The planted bench: an operation sleeping 20 ms (plus `delayMs`), a call allocating nothing (or one small object),
 * two worker processes each holding nothing (or `retainMib` MiB, filled), and how many runs it took.
 */
function planted(plants: Plants): string {
	return `
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { uss } from ${JSON.stringify(MEMORY)};
import { benchResults } from ${JSON.stringify(RESULT)};
const plants = ${JSON.stringify(plants)};
const results = benchResults("planted");
const runs = results.runs(8, 3);
const times = [];
for (let i = 0; i <= runs; i++) {
	const started = performance.now();
	await sleep(20 + plants.delayMs);
	times.push(performance.now() - started);
}
results.time("an operation", times.slice(1), { cold: times[0] });
let sink = 0;
const kept = [];
results.allocated("a call", plants.allocate ? () => { kept[0] = { sink }; } : () => { sink += 1; }, 20_000);
const worker = \`const held = Buffer.alloc(\${plants.retainMib} * 1024 * 1024, 1); console.log("ready"); setInterval(() => held, 1000);\`;
const workers = [0, 1].map(() => spawn(process.execPath, ["-e", worker], { stdio: ["ignore", "pipe", "inherit"] }));
await Promise.all(workers.map((child) => new Promise((resolve) => child.stdout.once("data", resolve))));
const readings = await Promise.all(workers.map((child) => uss(child.pid)));
for (const child of workers) child.kill();
results.memory("a worker (each worker)", readings);
results.count("runs", [runs], { threshold: { kind: "absolute", amount: 100 } });
await results.write();
`;
}

/** A bench recording `value` as its one time, from `values` by its run (a counter file beside it), and `extra`. */
function recording(values: readonly number[], extra = ""): string {
	return `
import { readFileSync, writeFileSync } from "node:fs";
import { benchResults } from ${JSON.stringify(RESULT)};
const counter = new URL("./count", import.meta.url);
let count = 0;
try { count = Number(readFileSync(counter, "utf8")); } catch {}
writeFileSync(counter, String(count + 1));
const results = benchResults("recording");
const values = ${JSON.stringify(values)};
results.time("an operation", [values[count % values.length]]);
${extra}
await results.write();
`;
}

/** The progress lines of `out`: `round 1/4 planted: base 0.4 s, head 0.4 s (load 3.1)` as `[round, first side]`. */
function order(out: string, bench: string): [string, string][] {
	return [...out.matchAll(new RegExp(`^round (\\S+) ${bench}: (base|head) `, "gm"))].map((m) => [m[1]!, m[2]!]);
}

/** The table row of `metric` in `out`. */
function rowOf(out: string, metric: string): string {
	return out.split("\n").find((line) => line.includes(`| ${metric} |`)) ?? "";
}

describe("planted regressions", () => {
	it("exit 1, each row regressed, the sides alternating over 4 quick rounds with the quick counts", async () => {
		const base = await side("base", { planted: planted(NONE) });
		const head = await side("head", { planted: planted({ delayMs: 5, allocate: true, retainMib: 2 }) });
		const { code, out, kept } = await compare("--base", base, "--head", head, "--quick", "planted");
		assert.equal(code, 1, out);
		// 4 rounds, then 5 more confirming the regressions.
		assert.deepEqual(
			kept,
			[1, 2, 3, 4, 5, 6, 7, 8, 9]
				.flatMap((round) => [`${round}-planted-base.json`, `${round}-planted-head.json`])
				.toSorted(),
		);
		for (const metric of ["an operation", "a call", "a worker (each worker)"]) {
			assert.match(rowOf(out, metric), /\*\*REGRESSED\*\*/, out);
		}
		assert.deepEqual(order(out, "planted"), [
			["1/4", "base"],
			["2/4", "head"],
			["3/4", "base"],
			["4/4", "head"],
		]);
		assert.match(rowOf(out, "runs"), /\| 3 \(3 to 3\) \| 3 \(3 to 3\) \|/, out);
		assert.match(out, /^REGRESSED: planted \| an operation$/m);
	});

	it("exit 0 when both sides run the same code, over 5 full rounds", async () => {
		const base = await side("base", { planted: planted(NONE) });
		const head = await side("head", { planted: planted(NONE) });
		const { code, out } = await compare("--base", base, "--head", head);
		assert.equal(code, 0, out);
		assert.equal(order(out, "planted").length, 5);
		assert.match(rowOf(out, "runs"), /\| 8 \(8 to 8\) \| 8 \(8 to 8\) \|/, out);
	});
});

describe("runs and metrics the compare cannot judge", () => {
	it("a failed run exits 1, naming the bench, the side and the round", async () => {
		const base = await side("base", { recording: recording([100]) });
		const head = await side("head", { recording: `throw new Error("crash sentinel");` });
		const { code, out } = await compare("--base", base, "--head", head, "--quick");
		assert.equal(code, 1, out);
		assert.match(out, /^FAILED: recording \(head, round 1\): exit 1:/m);
		assert.match(out, /crash sentinel/);
	});

	it("a failed run is said at once and its bench runs no more, while the others complete", async () => {
		const base = await side("base", { broken: recording([100]), recording: recording([100]) });
		const head = await side("head", { broken: `throw new Error("crash sentinel");`, recording: recording([100]) });
		const { code, out } = await compare("--base", base, "--head", head, "--quick");
		assert.equal(code, 1, out);
		assert.equal(order(out, "broken").length, 1);
		assert.equal(order(out, "recording").length, 4);
		assert.ok(out.indexOf("FAILED: broken") < out.indexOf("| bench |"), out);
		assert.match(rowOf(out, "an operation"), /\| recording \| an operation \|.*\| unchanged \|$/);
		assert.doesNotMatch(out, /\| broken \|/);
	});

	it("a bench whose results are not finite numbers, or record a metric twice, fails naming the metric", async () => {
		const written = `
import { writeFileSync } from "node:fs";
const metric = { name: "an operation", unit: "ms", better: "lower", median: null, min: 1, max: 1, n: 1, threshold: { kind: "relative", share: 0.1 } };
writeFileSync(process.env.P4_BENCH_JSON, JSON.stringify({ format: 1, bench: "written", args: [], node: "26", machine: "m", quick: true, startedAt: "", load: { start: [1, 1, 1], end: [1, 1, 1] }, metrics: [metric] }));
`;
		const base = await side("base", { written: recording([100]) });
		const head = await side("head", { written });
		const invalid = await compare("--base", base, "--head", head, "--quick");
		assert.equal(invalid.code, 1, invalid.out);
		assert.match(invalid.out, /FAILED: written \(.*\): its results are invalid: an operation: a value/);
		const twice = await side("twice", {
			written: recording([100], `results.count("cost", [0]); results.count("cost", [5]);`),
		});
		const duplicate = await compare("--base", base, "--head", twice, "--quick");
		assert.equal(duplicate.code, 1, duplicate.out);
		assert.match(duplicate.out, /cost \(count\) recorded twice/);
	});

	it("a metric a side left out in some rounds fails as incomplete, naming the rounds", async () => {
		// The head reports a slower value in its first run only: not a regression observed once.
		const partial = recording([100]).replace(
			'results.time("an operation", [values[count % values.length]]);',
			'if (count === 0) results.time("an operation", [120]);',
		);
		const base = await side("base", { recording: recording([100]) });
		const head = await side("head", { recording: partial });
		const { code, out } = await compare("--base", base, "--head", head, "--quick");
		assert.equal(code, 1, out);
		assert.match(out, /^INCOMPLETE: recording \| an operation \(head: no value in rounds 2, 3, 4\)$/m);
	});

	it("a result file that is not an object fails its bench, and the other benches run", async () => {
		const nothing = `import { writeFileSync } from "node:fs"; writeFileSync(process.env.P4_BENCH_JSON, "null");`;
		const fixture = await side("fixture", { a: nothing, b: recording([100]) });
		const { code, out } = await compare("--base", fixture, "--head", fixture, "--quick");
		assert.equal(code, 1, out);
		assert.match(out, /^FAILED: a \(base, round 1\): its results are invalid: not the result format$/m);
		assert.match(rowOf(out, "an operation"), /\| b \| an operation \|.*\| unchanged \|$/);
	});

	it("a metric gone from the head exits 2", async () => {
		const base = await side("base", { recording: recording([100], `results.time("old", [5]);`) });
		const head = await side("head", { recording: recording([100]) });
		const { code, out } = await compare("--base", base, "--head", head, "--quick");
		assert.equal(code, 2, out);
		assert.match(out, /^INCONCLUSIVE: recording \| old \(gone\)$/m);
	});

	it("a bench only the head has runs alone, and comparing nothing exits 2", async () => {
		const base = await side("base", {});
		const head = await side("head", { recording: recording([100]) });
		const { code, out } = await compare("--base", base, "--head", head, "--quick");
		assert.equal(code, 2, out);
		assert.match(out, /^recording: the base has no such bench; the head runs alone$/m);
		assert.match(rowOf(out, "an operation"), /\| new \|$/);
		assert.match(out, /^INCONCLUSIVE: no metric was compared against the base$/m);
		assert.deepEqual(
			order(out, "recording").map(([, first]) => first),
			["head", "head", "head", "head"],
		);
	});

	it("a row whose rounds disagree is rerun, then inconclusive (exit 2)", async () => {
		// The head is 50 % slower every other run: past the threshold, but half the rounds are not worse.
		const base = await side("base", { recording: recording([100]) });
		const head = await side("head", { recording: recording([150, 100]) });
		const { code, out } = await compare("--base", base, "--head", head, "--quick");
		assert.equal(code, 2, out);
		assert.match(out, /^round 9 \(rerun 5\/5\) recording: /m);
		assert.match(rowOf(out, "an operation"), /5 of 9 worse \| \*\*INCONCLUSIVE\*\*/, out);
	});
});

describe("confirming a regression", () => {
	it("reruns a row regressed in the first rounds, and it does not fail when the reruns do not confirm it", async () => {
		// The head is 50 % slower in the 4 planned rounds only: flagged, then 5 rounds unchanged leave it unchanged.
		const base = await side("base", { recording: recording([100]) });
		const head = await side("head", { recording: recording([150, 150, 150, 150, 100, 100, 100, 100, 100]) });
		const { code, out } = await compare("--base", base, "--head", head, "--quick");
		assert.equal(code, 0, out);
		assert.match(out, /^round 9 \(rerun 5\/5\) recording: /m);
		assert.match(rowOf(out, "an operation"), /4 of 9 worse \| unchanged \|/, out);
	});

	it("runs a confirmation to its end: a dip in one rerun does not end it", async () => {
		// +8 % in the first rerun, +20 % in every other round: regressed over all nine, though after the first rerun the
		// median alone looked unchanged.
		const base = await side("base", { recording: recording([100]) });
		const head = await side("head", { recording: recording([108, 108, 120, 120, 108, 120, 120, 120, 120]) });
		const { code, out } = await compare("--base", base, "--head", head, "--quick");
		assert.equal(code, 1, out);
		assert.match(out, /^round 9 \(rerun 5\/5\) recording: /m);
		assert.match(rowOf(out, "an operation"), /9 of 9 worse \| \*\*REGRESSED\*\* \|/, out);
	});

	it("exits 2 when the reruns leave a flagged row inconclusive", async () => {
		const base = await side("base", { recording: recording([100]) });
		const head = await side("head", { recording: recording([150, 150, 150, 150, 100, 150, 100, 150, 100]) });
		const { code, out } = await compare("--base", base, "--head", head, "--quick");
		assert.equal(code, 2, out);
		assert.match(rowOf(out, "an operation"), /6 of 9 worse \| \*\*INCONCLUSIVE\*\* \|/, out);
	});
});

describe("--against p3", () => {
	it("runs the base side as the head's benches with --app p3", async () => {
		const bench = recording([100]).replace(
			'results.time("an operation", [values[count % values.length]]);',
			'results.time("an operation", [process.argv.includes("p3") ? 100 : 150]);',
		);
		const head = await side("head", { recording: bench });
		const { code, out } = await compare("--head", head, "--against", "p3", "--quick", "recording");
		assert.equal(code, 1, out);
		assert.match(out, /^base: p3 of .* \(--app p3\)$/m);
		assert.match(
			rowOf(out, "an operation"),
			/\| 100 ms \(100 to 100\) \| 150 ms \(150 to 150\) \| \+50\.0 %, 9 of 9 worse \| \*\*REGRESSED\*\* \|/,
		);
	});

	it("needs bench names", async () => {
		const head = await side("head", { recording: recording([100]) });
		const { code, out } = await compare("--head", head, "--against", "p3");
		assert.equal(code, 1);
		assert.match(out, /--against p3 names its benches/);
	});
});

describe("one compare at a time", () => {
	it("refuses a second compare of the same head; SIGTERM stops the bench, removes its directory and data, frees the lock, reports nothing", async () => {
		// The bench writes data of its own in its temporary directory, as the apply bench copies the app there.
		const hanging = `
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const data = mkdtempSync(join(tmpdir(), "p4-copy-"));
writeFileSync(join(data, "store.sqlite"), "data");
writeFileSync(new URL("./running", import.meta.url), JSON.stringify({ pid: process.pid, json: process.env.P4_BENCH_JSON, data }));
setInterval(() => {}, 1000);
`;
		const base = await side("base", { hanging });
		const head = await side("head", { hanging });
		const flags = ["--conditions=source", "--disable-warning=ExperimentalWarning"];
		const first: ChildProcess = spawn(
			process.execPath,
			[...flags, join(APP, "bench", "compare", "compare.ts"), "--base", base, "--head", head, "--quick"],
			{ cwd: APP, env: env(), stdio: ["ignore", "pipe", "ignore"] },
		);
		let printed = "";
		first.stdout!.setEncoding("utf8").on("data", (text: string) => {
			printed += text;
		});
		try {
			const running = await eventually(
				async () =>
					JSON.parse(await readFile(join(base, "bench", "running"), "utf8")) as {
						pid: number;
						json: string;
						data: string;
					},
				() => true,
				30_000,
			);
			const second = await compare("--base", base, "--head", head, "--quick");
			assert.equal(second.code, 1);
			assert.match(second.out, /another compare uses .*; one at a time/);
			// Another temporary directory does not make it another compare.
			const elsewhere = await compareIn({ ...env(), TMPDIR: dir }, ["--base", base, "--head", head, "--quick"]);
			assert.equal(elsewhere.code, 1);
			assert.match(elsewhere.out, /another compare uses/);
			const exited = new Promise<number | null>((resolve) => first.once("exit", resolve));
			first.kill("SIGTERM");
			assert.equal(await exited, 128 + 15);
			// A stopped compare reports no table and no exit it did not reach.
			assert.doesNotMatch(printed, /\| bench \||^exit /m);
			await eventually(
				() => {
					try {
						process.kill(running.pid, 0);
						return true;
					} catch {
						return false;
					}
				},
				(alive) => !alive,
			);
			// The run's directory, which held its JSON and what the bench wrote.
			await assert.rejects(access(join(running.json, "..")), { code: "ENOENT" });
			await assert.rejects(access(running.data), { code: "ENOENT" });
			// The lock is free: the next compare of the head gets past it (to a bench the head does not have).
			const next = await compare("--base", base, "--head", head, "--quick", "missing");
			assert.match(next.out, /the head has no bench/);
		} finally {
			first.kill("SIGKILL");
		}
	});
});

/** A git checkout shaped as this one in the case's directory, its `apps/p4` running this compare and a bench `x`. */
async function fakeCheckout(x: string): Promise<{ readonly repo: string; readonly app: string }> {
	const repo = join(dir, "repo");
	const app = join(repo, "apps", "p4");
	const compareDir = join(app, "bench", "compare");
	await mkdir(compareDir, { recursive: true });
	// The compare's entry is copied, so it takes this checkout as its own; the modules it imports are this checkout's.
	await writeFile(join(compareDir, "compare.ts"), await readFile(join(APP, "bench", "compare", "compare.ts")));
	for (const module of ["checkout", "process", "report", "verdict"]) {
		await symlink(join(APP, "bench", "compare", `${module}.ts`), join(compareDir, `${module}.ts`));
	}
	await symlink(join(APP, "bench", "support"), join(app, "bench", "support"));
	await writeFile(join(app, "bench", "x.ts"), x);
	await writeFile(join(repo, ".gitignore"), "node_modules\ndist\n");
	const build = `node -e "require('fs').writeFileSync('dist', 'built')"`;
	await writeFile(join(repo, "package.json"), JSON.stringify({ name: "fake", version: "1.0.0", scripts: { build } }));
	const lock = {
		name: "fake",
		version: "1.0.0",
		lockfileVersion: 3,
		packages: { "": { name: "fake", version: "1.0.0" } },
	};
	await writeFile(join(repo, "package-lock.json"), JSON.stringify(lock));
	const git = (...args: string[]) =>
		new Promise<void>((resolve, reject) =>
			execFile(
				"git",
				["-c", "user.name=Bench", "-c", "user.email=bench@example.com", ...args],
				{ cwd: repo },
				(error) => (error === null ? resolve() : reject(error)),
			),
		);
	await git("init", "--quiet");
	await git("add", ".");
	await git("commit", "--quiet", "-m", "one");
	return { repo, app };
}

describe("the exit's cleanups", () => {
	it("remove a run's directory on a signal, though the run still waits for its output to close", async () => {
		// A bench leaves a process in a group of its own holding its stdout and stderr: on SIGTERM the run's group is
		// gone at once and the signal's exit comes while the run still waits for its streams; only the exit's cleanups
		// remove its directory.
		const escaping = `
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
const escaped = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached: true, stdio: ["ignore", "inherit", "inherit"] });
writeFileSync(new URL("./running", import.meta.url), JSON.stringify({ json: process.env.P4_BENCH_JSON, escaped: escaped.pid }));
setInterval(() => {}, 1000);
`;
		const base = await side("base", { escaping });
		const head = await side("head", { escaping });
		const flags = ["--conditions=source", "--disable-warning=ExperimentalWarning"];
		const compared = spawn(
			process.execPath,
			[...flags, join(APP, "bench", "compare", "compare.ts"), "--base", base, "--head", head, "--quick"],
			{ cwd: APP, env: env(), stdio: "ignore" },
		);
		let escaped = 0;
		try {
			const running = await eventually(
				async () =>
					JSON.parse(await readFile(join(base, "bench", "running"), "utf8")) as { json: string; escaped: number },
				() => true,
				30_000,
			);
			escaped = running.escaped;
			const exited = new Promise<number | null>((resolve) => compared.once("exit", resolve));
			compared.kill("SIGTERM");
			assert.equal(await exited, 128 + 15);
			await assert.rejects(access(join(running.json, "..")), { code: "ENOENT" });
		} finally {
			compared.kill("SIGKILL");
			if (escaped > 0) process.kill(escaped, "SIGKILL");
		}
	});
});

describe("a side directory outside a p4 checkout", () => {
	it("is prepared and locked as itself, also inside another project's git repository", async () => {
		const project = join(dir, "project");
		await mkdir(project);
		await new Promise<void>((resolve, reject) =>
			execFile("git", ["init", "--quiet"], { cwd: project }, (error) =>
				error === null ? resolve() : reject(error),
			),
		);
		const fixture = await side("project/side", { recording: recording([100]) });
		const base = await side("base", { recording: recording([100]) });
		const prepared = await compare("--head", fixture, "--base", base, "--prepare");
		assert.equal(prepared.code, 0, prepared.out);
		assert.match(prepared.out, /^prepared: /m);
	});
});

describe("one compare per checkout, whatever its spelling", () => {
	/** A bench that says it runs (a marker beside the case) and waits. */
	const waiting = () => `
import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(join(dir, "running"))}, "1");
setInterval(() => {}, 1000);
`;

	/** Runs a compare of the checkout `app` with `args` that holds its locks while its bench waits; answers it. */
	async function holding(app: string, args: readonly string[]): Promise<ChildProcess> {
		await rm(join(dir, "running"), { force: true });
		const flags = ["--conditions=source", "--disable-warning=ExperimentalWarning"];
		const holder = spawn(process.execPath, [...flags, join(app, "bench", "compare", "compare.ts"), ...args], {
			cwd: app,
			env: env(),
			stdio: "ignore",
		});
		await eventually(
			() => access(join(dir, "running")),
			() => true,
			30_000,
		);
		return holder;
	}

	/** Stops `holder` and waits for its end. */
	async function stop(holder: ChildProcess): Promise<void> {
		const exited = new Promise((resolve) => holder.once("exit", resolve));
		holder.kill("SIGTERM");
		await exited;
	}

	/** Runs the checkout `app`'s compare with `args`, bounded to 3 minutes. */
	function compareOf(app: string, args: readonly string[]): Promise<{ code: number | null; out: string }> {
		const flags = ["--conditions=source", "--disable-warning=ExperimentalWarning"];
		return new Promise((resolve) =>
			execFile(
				process.execPath,
				[...flags, join(app, "bench", "compare", "compare.ts"), ...args],
				{ cwd: app, env: env(), timeout: 180_000 },
				(error, stdout, stderr) =>
					resolve({ code: error === null ? 0 : (error.code as number), out: stdout + stderr }),
			),
		);
	}

	it("an explicit --head <checkout>/apps/p4 and the default head exclude each other, --prepare included", async () => {
		const { repo, app } = await fakeCheckout(waiting());
		const baseA = await side("baseA", {});
		const baseB = await side("baseB", {});
		const explicit = await holding(app, ["--head", app, "--base", baseA, "--quick", "x"]);
		try {
			const prepared = await compareOf(app, ["--base", baseB, "--prepare"]);
			assert.equal(prepared.code, 1, prepared.out);
			assert.match(prepared.out, new RegExp(`another compare uses ${repo}; one at a time`));
			await assert.rejects(access(join(repo, "dist")), { code: "ENOENT" });
		} finally {
			await stop(explicit);
		}
		const implicit = await holding(app, ["--base", baseA, "--quick", "x"]);
		try {
			const prepared = await compareOf(app, ["--head", app, "--base", baseB, "--prepare"]);
			assert.equal(prepared.code, 1, prepared.out);
			assert.match(prepared.out, /another compare uses/);
		} finally {
			await stop(implicit);
		}
	});

	it("an explicit --base <checkout>-bench-base/apps/p4 and a ref's base exclude each other", async () => {
		const { repo, app } = await fakeCheckout(waiting());
		const made = await compareOf(app, ["--base", "HEAD", "--prepare"]);
		assert.equal(made.code, 0, made.out);
		const head = await side("headH", { x: waiting() });
		const holder = await holding(app, [
			"--head",
			head,
			"--base",
			join(`${repo}-bench-base`, "apps", "p4"),
			"--quick",
			"x",
		]);
		try {
			const prepared = await compareOf(app, ["--base", "HEAD", "--prepare"]);
			assert.equal(prepared.code, 1, prepared.out);
			assert.match(prepared.out, new RegExp(`another compare uses ${repo}-bench-base; one at a time`));
		} finally {
			await stop(holder);
		}
	});
});
