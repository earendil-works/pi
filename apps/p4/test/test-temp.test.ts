// The run's temporary folder and the processes a run leaves (`scripts/test-temp.ts`, `scripts/test.ts`): a run's end
// ends what the run launched, by evidence of the launch only (the run's environment on Linux, a launched copy's
// supervisor, their descendants), never a process that merely names the folder or one on a terminal; each by its
// identity (a reused pid is spared), once with SIGTERM; a stale run (its owner gone) is ended before its folder goes,
// never a live one, never through a link; a folder whose processes did not end stays. Windows reaps nothing.

import assert from "node:assert/strict";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { endJobLeftovers, endRun, type ProcessTable, type Seen, signalGroup, startOf } from "../scripts/test-temp.ts";

const P4 = fileURLToPath(new URL("..", import.meta.url));
const RUNNER = fileURLToPath(new URL("../scripts/test.ts", import.meta.url));
const TEST_TEMP = pathToFileURL(fileURLToPath(new URL("../scripts/test-temp.ts", import.meta.url))).href;

/** The cases that signal real processes: Windows reaps nothing. */
const SIGNALS = process.platform === "win32" ? "Windows reaps nothing" : false;

/** How long a process these tests start may live at most, whatever happens to the test. */
const LIFE_MS = 60_000;

/** Node code that waits `LIFE_MS`, then ends. */
const IDLE = `setTimeout(() => {}, ${LIFE_MS})`;

/**
 * A stand-in of a launched copy's supervisor (`src/supervisor.ts <data> <state> ...`): starts a "server" with no
 * evidence of the run but its parent, writes both pids to its third argument once it handles SIGTERM, and on SIGTERM
 * writes to its fourth (if any) whether its data folder still exists.
 */
const SUPERVISOR = `import { spawn } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
const [data, , pids, seen] = process.argv.slice(2);
const server = spawn(process.execPath, ["-e", ${JSON.stringify(IDLE)}], { stdio: "ignore", env: { PATH: process.env.PATH } });
process.on("SIGTERM", () => {
	if (seen) writeFileSync(seen, String(existsSync(data)));
	process.exit(0);
});
setTimeout(() => {}, ${LIFE_MS});
writeFileSync(pids, JSON.stringify({ supervisor: process.pid, server: server.pid }));
`;

/** Writes the supervisor stand-in at `<dir>/src/supervisor.ts`; returns its path. */
function supervisorIn(dir: string): string {
	const path = join(dir, "src", "supervisor.ts");
	mkdirSync(join(dir, "src"), { recursive: true });
	writeFileSync(path, SUPERVISOR);
	return path;
}

/** Waits until `path` exists and returns its JSON; fails after 15 s. */
async function written<T>(path: string): Promise<T> {
	const deadline = Date.now() + 15_000;
	while (!existsSync(path)) {
		assert.ok(Date.now() < deadline, `${path} not written`);
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
	return JSON.parse(readFileSync(path, "utf8")) as T;
}

/** Whether `pid` runs (not a zombie). */
function runs(pid: number): boolean {
	return startOf(pid) !== undefined;
}

/** Waits until `pid` no longer runs; fails after 15 s. */
async function gone(pid: number): Promise<void> {
	const deadline = Date.now() + 15_000;
	while (runs(pid)) {
		assert.ok(Date.now() < deadline, `process ${pid} still runs`);
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
}

/** Ends the processes of `pids` a test started (through others too) that still run. */
function endAll(pids: readonly (number | undefined)[]): void {
	for (const pid of pids) {
		if (pid === undefined || !runs(pid)) continue;
		try {
			process.kill(pid, "SIGKILL");
		} catch {
			// Gone meanwhile.
		}
	}
}

/** A test's own home, and where a run under it keeps its folders (the user's cache folder, as `setTestTemp`). */
function home(base: string): { env: NodeJS.ProcessEnv; root: string } {
	const dir = join(base, "home");
	const local = join(dir, "AppData", "Local");
	const cache = join(dir, ".cache");
	const { NODE_TEST_CONTEXT: _, P4_FACET_CACHE: __, P4_TEST_JOB: ___, ...env } = process.env;
	const root =
		process.platform === "win32"
			? join(local, "p4-tests")
			: process.platform === "darwin"
				? join(dir, "Library", "Caches", "p4-tests")
				: join(cache, "p4-tests");
	mkdirSync(root, { recursive: true });
	return {
		env: { ...env, HOME: dir, USERPROFILE: dir, LOCALAPPDATA: local, XDG_CACHE_HOME: cache },
		root,
	};
}

/** Runs `setTestTemp` in a process of its own with `env` and lets it exit. */
function setTestTempIn(cwd: string, env: NodeJS.ProcessEnv): void {
	const run = spawnSync(
		process.execPath,
		["--input-type=module", "-e", `import { setTestTemp } from ${JSON.stringify(TEST_TEMP)}; setTestTemp();`],
		{ cwd, env, encoding: "utf8", timeout: 60_000 },
	);
	assert.ifError(run.error);
	assert.equal(run.status, 0, run.stderr);
}

/** A process table of stand-ins (pid to what differs from a plain process); signals recorded and, by default, ending them. */
function table(
	processes: Map<number, Partial<Seen>>,
	{ ends = true }: { ends?: boolean } = {},
): ProcessTable & { sent: [number, NodeJS.Signals][] } {
	const sent: [number, NodeJS.Signals][] = [];
	return {
		sent,
		list: () =>
			[...processes].map(([pid, seen]) => ({
				pid,
				ppid: 1,
				pgid: pid,
				start: "1",
				tty: false,
				args: [],
				env: [],
				...seen,
			})),
		startsOf: (pids) =>
			new Map(pids.flatMap((pid) => (processes.has(pid) ? [[pid, processes.get(pid)?.start ?? "1"] as const] : []))),
		signal: (pid, signal) => {
			sent.push([pid, signal]);
			if (ends) processes.delete(pid);
		},
	};
}

describe("a run's processes", { skip: SIGNALS }, () => {
	it("a timed-out job's launched copy and its server end with the run; a process naming the run's folder runs on", async () => {
		const base = mkdtempSync(join(tmpdir(), "p4-reap-"));
		const { env, root } = home(base);
		const supervisor = supervisorIn(join(base, "copy"));
		const pids = join(base, "pids.json");
		const copyPids = join(base, "copy-pids.json");
		let started: { reader?: number; ofJob?: number; supervisor?: number; server?: number } = {};
		try {
			const file = join(base, "leaves.test.mjs");
			// A copy with no environment of the run's (its supervisor's arguments are the evidence), a reader that only
			// names the run's folder, and one outside it with the job's environment; then a hang past the file's limit.
			writeFileSync(
				file,
				`import { spawn } from "node:child_process";
				import { join } from "node:path";
				import { writeFileSync } from "node:fs";
				import { tmpdir } from "node:os";
				import { test } from "node:test";
				const start = (args, cwd, env) => {
					const child = spawn(process.execPath, args, { cwd, env, detached: true, stdio: "ignore" });
					child.unref();
					return child.pid;
				};
				test("leaves processes", async () => {
					const bare = { PATH: process.env.PATH };
					start([${JSON.stringify(supervisor)}, join(tmpdir(), "data"), join(tmpdir(), "state"), ${JSON.stringify(copyPids)}], tmpdir(), bare);
					const reader = start(["-e", ${JSON.stringify(IDLE)}, join(tmpdir(), "server.log")], tmpdir(), bare);
					const ofJob = start(["-e", ${JSON.stringify(IDLE)}], ${JSON.stringify(base)}, process.env);
					writeFileSync(${JSON.stringify(pids)}, JSON.stringify({ reader, ofJob }));
					await new Promise(() => setInterval(() => {}, 1000));
				});`,
			);
			const logs = join(base, "logs");
			const run = spawnSync(
				process.execPath,
				[RUNNER, relative(P4, file), "--no-page", "--file-timeout", "4", "--logs", logs],
				{ cwd: P4, env, encoding: "utf8", timeout: 90_000 },
			);
			assert.ifError(run.error);
			started = { ...(await written<typeof started>(pids)), ...(await written<typeof started>(copyPids)) };
			assert.equal(run.status, 1, run.stdout + run.stderr);
			assert.match(run.stdout, /timed out/);
			await gone(started.supervisor ?? 0);
			await gone(started.server ?? 0);
			assert.match(run.stderr, /p4 tests: ended \d+ process(es)? the run left under /);
			if (process.platform === "linux") {
				await gone(started.ofJob ?? 0);
				const log = readFileSync(join(logs, readdirSync(logs)[0]), "utf8");
				assert.match(log, /^✖ p4 tests: sent SIGTERM to 1 process the job left running$/m);
			}
			assert.ok(runs(started.reader ?? 0), "the reader of the run's log runs on");
			assert.deepEqual(
				readdirSync(root).filter((name) => name.startsWith("run-")),
				[],
				"the run's folder removed",
			);
		} finally {
			endAll(Object.values(started));
			rmSync(base, { recursive: true, force: true });
		}
	});

	it("a stale run's launched copy ends before its folder goes; a live run, a link and its target are left", async () => {
		const base = mkdtempSync(join(tmpdir(), "p4-reap-"));
		const { env, root } = home(base);
		const supervisor = supervisorIn(join(base, "copy"));
		const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
		const copies: { supervisor?: number; server?: number }[] = [];
		const copy = async (folder: string, seen?: string): Promise<{ supervisor?: number; server?: number }> => {
			mkdirSync(join(folder, "data"), { recursive: true });
			const pids = join(base, `${copies.length}.json`);
			const args = [supervisor, join(folder, "data"), join(folder, "state"), pids, ...(seen ? [seen] : [])];
			spawn(process.execPath, args, {
				cwd: base,
				env: { PATH: process.env.PATH },
				detached: true,
				stdio: "ignore",
			}).unref();
			// Written once it handles SIGTERM.
			const started = await written<{ supervisor?: number; server?: number }>(pids);
			copies.push(started);
			return started;
		};
		try {
			// Its owner is gone: a pid no process has.
			const stale = join(root, "run-old");
			mkdirSync(stale);
			writeFileSync(join(stale, "owner"), "999999999 1\n");
			const seen = join(base, "seen");
			const staleCopy = await copy(stale, seen);
			// A live run (this test is its owner), however old, whose name begins as the stale one's.
			const live = join(root, "run-old2");
			mkdirSync(live);
			writeFileSync(join(live, "owner"), `${process.pid} ${startOf(process.pid)}\n`);
			const liveCopy = await copy(live);
			utimesSync(live, twoDaysAgo, twoDaysAgo);
			// A link named like a run, to an old folder with a copy of its own.
			const target = join(base, "elsewhere");
			mkdirSync(target);
			const targetCopy = await copy(target);
			utimesSync(target, twoDaysAgo, twoDaysAgo);
			symlinkSync(target, join(root, "run-link"));
			// An older runner's folder: no owner file, a day old.
			const aged = join(root, "run-aged");
			mkdirSync(aged);
			utimesSync(aged, twoDaysAgo, twoDaysAgo);

			setTestTempIn(base, env);

			await gone(staleCopy.supervisor ?? 0);
			await gone(staleCopy.server ?? 0);
			assert.equal(readFileSync(seen, "utf8"), "true", "ended while its folder was still there");
			assert.equal(existsSync(stale), false);
			assert.equal(existsSync(aged), false);
			assert.ok(existsSync(join(live, "owner")), "the live run keeps its folder");
			assert.ok(existsSync(join(root, "run-link")) && existsSync(target), "the link and its target are left");
			for (const each of [liveCopy, targetCopy]) {
				assert.ok(
					runs(each.supervisor ?? 0) && runs(each.server ?? 0),
					"a live run's or the link target's copy runs on",
				);
			}
		} finally {
			endAll(copies.flatMap((each) => [each.supervisor, each.server]));
			rmSync(base, { recursive: true, force: true });
		}
	});

	it("a SIGTERM to a caller of setTestTemp (the mutation runner) ends its launched copy and removes its folder", async () => {
		const base = mkdtempSync(join(tmpdir(), "p4-reap-"));
		const { env } = home(base);
		const supervisor = supervisorIn(join(base, "copy"));
		let started: { supervisor?: number; server?: number } = {};
		const caller = spawn(
			process.execPath,
			[
				"--input-type=module",
				"-e",
				`import { spawn } from "node:child_process";
				import { join } from "node:path";
				import { setTestTemp } from ${JSON.stringify(TEST_TEMP)};
				const folder = setTestTemp();
				spawn(process.execPath, [${JSON.stringify(supervisor)}, join(folder, "data"), join(folder, "state"), ${JSON.stringify(join(base, "pids.json"))}], { detached: true, stdio: "ignore", env: { PATH: process.env.PATH } }).unref();
				process.send(folder);
				setTimeout(() => {}, ${LIFE_MS});`,
			],
			{ cwd: base, env, stdio: ["ignore", "ignore", "inherit", "ipc"] },
		);
		try {
			const [folder] = (await once(caller, "message")) as [string];
			started = await written(join(base, "pids.json"));
			const exited = once(caller, "exit");
			caller.kill("SIGTERM");
			assert.deepEqual(await exited, [124, null]);
			await gone(started.supervisor ?? 0);
			await gone(started.server ?? 0);
			assert.equal(existsSync(folder), false);
		} finally {
			caller.kill("SIGKILL");
			endAll(Object.values(started));
			rmSync(base, { recursive: true, force: true });
		}
	});

	it(
		"a program on a terminal with the run's environment runs on",
		{
			skip:
				process.platform !== "linux" || spawnSync("script", ["--version"]).status !== 0 ? "no Linux script" : false,
		},
		async () => {
			const base = mkdtempSync(join(tmpdir(), "p4-reap-"));
			const run = join(base, "run-x");
			mkdirSync(run);
			const pidFile = join(base, "pid");
			const program = `require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); ${IDLE}`;
			const terminal: ChildProcess = spawn(
				"script",
				["-qfc", `env TMPDIR=${run} ${process.execPath} -e '${program}'`, "/dev/null"],
				{ stdio: "ignore", detached: true },
			);
			let pid: number | undefined;
			try {
				pid = await written<number>(pidFile);
				endRun(run, { graceMs: 200 });
				assert.ok(runs(pid), "the program on the terminal runs on");
			} finally {
				endAll([pid]);
				terminal.kill("SIGKILL");
				rmSync(base, { recursive: true, force: true });
			}
		},
	);
});

describe("which processes a run's end takes", () => {
	const folder = (): string => mkdtempSync(join(tmpdir(), "p4-reap-run-"));

	it("only the run's environment, a launched copy and their descendants, never a mention or a terminal", () => {
		const run = folder();
		const processes = table(
			new Map<number, Partial<Seen>>([
				[901, { args: ["sh", "-c", `tail -f ${run}/case/log; echo done`] }],
				[902, { ppid: 901 }],
				[903, { env: [`OLDPWD=${run}/case`, `PWD=${run}`] }],
				[904, { args: ["editor", `/other${run}/notes`] }],
				[905, { env: [`TMPDIR=${run}`] }],
				[906, { env: [`TMPDIR=${run}2`] }],
				[907, { args: ["node", "/p4/src/supervisor.ts", join(run, "data"), join(run, "state"), "/p4/src/bin.ts"] }],
				[908, { ppid: 907 }],
				[909, { ppid: 908, pgid: 909 }],
				[910, { env: [`TMPDIR=${run}`], tty: true }],
				[911, { args: ["node", "/p4/src/supervisor.ts", "/elsewhere/data", join(run, "state")] }],
				[912, { env: [`P4_TEST_JOB=${join(run, "job-3")}`] }],
			]),
		);
		assert.deepEqual(endRun(run, { table: processes, graceMs: 0 }), []);
		assert.deepEqual(
			processes.sent.map(([pid]) => pid).sort(),
			[905, 907, 908, 909, 912],
			"a mention (args, OLDPWD/PWD, a longer folder's name), a terminal, a copy of another folder: none",
		);
		assert.equal(existsSync(run), false);
	});

	it("a pid reused between the scan and the signal is not signalled", () => {
		const marker = "/run-x/job-1";
		const processes = table(new Map([[907, { env: [`P4_TEST_JOB=${marker}`], start: "1" }]]));
		const startsOf = processes.startsOf;
		// Between the listing and the signal, 907 ended and another process took its pid.
		processes.startsOf = (pids) => new Map([...startsOf(pids)].map(([pid]) => [pid, "2"]));
		endJobLeftovers(marker, processes);
		assert.deepEqual(processes.sent, []);
	});

	it("a timed-out job's leftover child stays a target after its parent ends", () => {
		const marker = "/run-y/job-1";
		const processes = new Map<number, Partial<Seen>>([
			[908, { env: [`P4_TEST_JOB=${marker}`] }],
			[909, { ppid: 908 }],
		]);
		const stand = table(processes, { ends: false });
		const leftovers = endJobLeftovers(marker, stand);
		assert.equal(leftovers.found, 2);
		assert.deepEqual(stand.sent, [
			[908, "SIGTERM"],
			[909, "SIGTERM"],
		]);
		// 908 ended; init took 909.
		processes.delete(908);
		processes.set(909, { ppid: 1 });
		stand.sent.length = 0;
		leftovers.kill();
		assert.deepEqual(stand.sent, [[909, "SIGKILL"]]);
	});

	it("a process its job's stop already sent SIGTERM is not sent another", () => {
		const marker = "/run-z/job-1";
		const stand = table(new Map([[913, { env: [`P4_TEST_JOB=${marker}`], pgid: 913 }]]), { ends: false });
		// The job's process group, stopped at its limit.
		signalGroup(913, "SIGTERM", stand);
		endJobLeftovers(marker, stand);
		assert.deepEqual(stand.sent, [[-913, "SIGTERM"]]);
	});

	it("a child started as the last process ends is found by the second sweep", () => {
		const run = folder();
		const late = table(new Map([[914, { env: [`TMPDIR=${run}`] }]]));
		const list = late.list;
		let sweeps = 0;
		// The first listing missed it: its parent ended while it was read, and it started after the listing.
		late.list = (withArgs) => (sweeps++ === 0 ? [] : list(withArgs));
		endRun(run, { table: late, graceMs: 0 });
		assert.deepEqual(late.sent, [[914, "SIGTERM"]]);
	});

	it("a folder whose processes did not end stays, and says which", () => {
		const run = folder();
		try {
			const stand = table(new Map([[915, { env: [`TMPDIR=${run}`] }]]), { ends: false });
			const lines: string[] = [];
			const left = endRun(run, { table: stand, graceMs: 0, says: (line) => lines.push(line) });
			assert.deepEqual(
				left.map((seen) => seen.pid),
				[915],
			);
			assert.ok(stand.sent.some(([, signal]) => signal === "SIGKILL"));
			assert.ok(existsSync(run), "kept for the next run to try again");
			assert.match(lines.join("\n"), /1 process under .* did not end \(pids 915\)/);
		} finally {
			rmSync(run, { recursive: true, force: true });
		}
	});
});

describe("on Windows", { skip: process.platform === "win32" ? false : "Windows only" }, () => {
	it("a run's end signals nothing and removes its folder", () => {
		const base = mkdtempSync(join(tmpdir(), "p4-reap-"));
		try {
			const { env, root } = home(base);
			setTestTempIn(base, env);
			assert.deepEqual(readdirSync(root), []);
		} finally {
			rmSync(base, { recursive: true, force: true });
		}
	});
});
