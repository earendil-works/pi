// The run's temporary folder and the processes a run leaves (`scripts/test-temp.ts`, `scripts/test.ts`): a run's end
// ends what the run launched, by evidence of the launch only (the run's environment on Linux, a launched copy's
// supervisor by its whole command line, their descendants), never a process that merely names the folder or one on a
// terminal; each by its identity (a reused pid is spared, and so is a child listed under it), once with SIGTERM; a
// stale run (its owner gone) is ended before its folder goes, never a live one or one whose owner can't be told,
// never through a link; a folder whose processes did not end stays. Windows reaps nothing.

import assert from "node:assert/strict";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
	chmodSync,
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
import { join, relative, sep } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { endJobLeftovers, endRun, type ProcessTable, type Seen, signalGroup, startOf } from "../scripts/test-temp.ts";

const ROAM = fileURLToPath(new URL("..", import.meta.url));
const RUNNER = fileURLToPath(new URL("../scripts/test.ts", import.meta.url));
const TEST_TEMP = pathToFileURL(fileURLToPath(new URL("../scripts/test-temp.ts", import.meta.url))).href;

/** The cases that signal real processes: Windows reaps nothing. */
const SIGNALS = process.platform === "win32" ? "Windows reaps nothing" : false;

/** How long a process these tests start may live at most, whatever happens to the test. */
const LIFE_MS = 60_000;

/** Node code that waits `LIFE_MS`, then ends. */
const IDLE = `setTimeout(() => {}, ${LIFE_MS})`;

/**
 * A stand-in of a launched copy's supervisor, launched as `bin.ts` launches one (`supervisorArgs`): starts a "server"
 * with no evidence of the run but its parent, writes both pids to `PI_ROAM_STANDIN_PIDS` once it handles SIGTERM, and on
 * SIGTERM writes to `PI_ROAM_STANDIN_SEEN` (if set) whether its data folder still exists.
 */
const SUPERVISOR = `import { spawn } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
const [data] = process.argv.slice(2);
const server = spawn(process.execPath, ["-e", ${JSON.stringify(IDLE)}], { stdio: "ignore", env: { PATH: process.env.PATH } });
process.on("SIGTERM", () => {
	if (process.env.PI_ROAM_STANDIN_SEEN) writeFileSync(process.env.PI_ROAM_STANDIN_SEEN, String(existsSync(data)));
	process.exit(0);
});
setTimeout(() => {}, ${LIFE_MS});
writeFileSync(process.env.PI_ROAM_STANDIN_PIDS, JSON.stringify({ supervisor: process.pid, server: server.pid }));
`;

/** Writes the supervisor stand-in into the install `root` (`src/supervisor.ts`); returns `root`. */
function installIn(root: string): string {
	mkdirSync(join(root, "src"), { recursive: true });
	writeFileSync(join(root, "src", "supervisor.ts"), SUPERVISOR);
	return root;
}

/** Node's arguments that launch the copy of install `root` on data and state folders in `folder`, as `bin.ts` does. */
function supervisorArgs(root: string, folder: string): string[] {
	return [
		join(root, "src", "supervisor.ts"),
		join(folder, "data"),
		join(folder, "state"),
		join(root, "src", "bin.ts"),
		"server",
	];
}

/** A process a test started (through others too), by its identity. */
interface Started {
	readonly pid: number;
	readonly start: string | undefined;
}

/** Waits until `path` holds whole JSON (a writer may be halfway) and returns it; fails after 15 s. */
async function written<T>(path: string): Promise<T> {
	const deadline = Date.now() + 15_000;
	for (;;) {
		try {
			return JSON.parse(readFileSync(path, "utf8")) as T;
		} catch {
			assert.ok(Date.now() < deadline, `${path} not written`);
			await new Promise((resolve) => setTimeout(resolve, 20));
		}
	}
}

/** The processes of a pids file a stand-in wrote once ready, with their starts read now. */
async function startedIn(path: string): Promise<Record<string, Started>> {
	const pids = await written<Record<string, number>>(path);
	return Object.fromEntries(Object.entries(pids).map(([name, pid]) => [name, { pid, start: startOf(pid) }]));
}

/** Whether `started` still runs (not a zombie, not another process on its pid). */
function runs(started: Started): boolean {
	return started.start !== undefined && startOf(started.pid) === started.start;
}

/** Waits until `started` no longer runs; fails after 15 s. */
async function gone(started: Started): Promise<void> {
	const deadline = Date.now() + 15_000;
	while (runs(started)) {
		assert.ok(Date.now() < deadline, `process ${started.pid} still runs`);
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
}

/** Ends the processes a test started that still run, each only while its pid still has its start. */
function endAll(started: readonly (Started | undefined)[]): void {
	for (const each of started) {
		if (each === undefined || !runs(each)) continue;
		try {
			process.kill(each.pid, "SIGKILL");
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
	const { NODE_TEST_CONTEXT: _, PI_ROAM_FACET_CACHE: __, PI_ROAM_TEST_JOB: ___, ...env } = process.env;
	const root =
		process.platform === "win32"
			? join(local, "pi-roam-tests")
			: process.platform === "darwin"
				? join(dir, "Library", "Caches", "pi-roam-tests")
				: join(cache, "pi-roam-tests");
	mkdirSync(root, { recursive: true });
	return {
		env: { ...env, HOME: dir, USERPROFILE: dir, LOCALAPPDATA: local, XDG_CACHE_HOME: cache },
		root,
	};
}

/** Runs `setTestTemp` (with the process table `table`, code, if given) in a process of its own with `env`. */
function setTestTempIn(cwd: string, env: NodeJS.ProcessEnv, table = ""): void {
	const run = spawnSync(
		process.execPath,
		[
			"--input-type=module",
			"-e",
			`import { setTestTemp } from ${JSON.stringify(TEST_TEMP)}; setTestTemp(undefined${table ? `, ${table}` : ""});`,
		],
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
		const base = mkdtempSync(join(tmpdir(), "pi-roam-reap-"));
		const { env, root } = home(base);
		const install = installIn(join(base, "copy"));
		const pids = join(base, "pids.json");
		const copyPids = join(base, "copy-pids.json");
		let started: Record<string, Started> = {};
		let runner: ChildProcess | undefined;
		try {
			const file = join(base, "leaves.test.mjs");
			// A copy with no environment of the run's (its command line is the evidence), a reader that only names the
			// run's folder, and one outside it with the job's environment; then a hang past the file's limit.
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
					const copy = [join(${JSON.stringify(install)}, "src", "supervisor.ts"), join(tmpdir(), "data"), join(tmpdir(), "state"), join(${JSON.stringify(install)}, "src", "bin.ts"), "server"];
					start(copy, tmpdir(), { ...bare, PI_ROAM_STANDIN_PIDS: ${JSON.stringify(copyPids)} });
					const reader = start(["-e", ${JSON.stringify(IDLE)}, join(tmpdir(), "server.log")], tmpdir(), bare);
					const ofJob = start(["-e", ${JSON.stringify(IDLE)}], ${JSON.stringify(base)}, process.env);
					writeFileSync(${JSON.stringify(pids)}, JSON.stringify({ reader, ofJob }));
					await new Promise(() => setInterval(() => {}, 1000));
				});`,
			);
			const logs = join(base, "logs");
			const nested = spawn(
				process.execPath,
				[RUNNER, relative(ROAM, file), "--no-page", "--file-timeout", "4", "--logs", logs],
				{ cwd: ROAM, env, stdio: ["ignore", "pipe", "pipe"] },
			);
			runner = nested;
			let stdout = "";
			let stderr = "";
			nested.stdout.on("data", (chunk) => {
				stdout += chunk;
			});
			nested.stderr.on("data", (chunk) => {
				stderr += chunk;
			});
			const exited = once(nested, "exit", { signal: AbortSignal.timeout(90_000) });
			started = { ...(await startedIn(pids)), ...(await startedIn(copyPids)) };
			const [code] = await exited;
			assert.equal(code, 1, stdout + stderr);
			assert.match(stdout, /timed out/);
			await gone(started.supervisor);
			await gone(started.server);
			assert.match(stderr, /Pi Roam tests: ended \d+ process(es)? the run left under /);
			if (process.platform === "linux") {
				await gone(started.ofJob);
				const log = readFileSync(join(logs, readdirSync(logs)[0]), "utf8");
				assert.match(log, /^✖ Pi Roam tests: sent SIGTERM to 1 process the job left running$/m);
			}
			assert.ok(runs(started.reader), "the reader of the run's log runs on");
			assert.deepEqual(
				readdirSync(root).filter((name) => name.startsWith("run-")),
				[],
				"the run's folder removed",
			);
		} finally {
			runner?.kill("SIGKILL");
			endAll(Object.values(started));
			rmSync(base, { recursive: true, force: true });
		}
	});

	it(
		"a timed-out job's process that outlives its group's SIGTERM gets SIGKILL a grace later (slow)",
		{ skip: process.platform === "linux" ? false : "a job's own leftovers end at once on Linux only" },
		() => {
			const base = mkdtempSync(join(tmpdir(), "pi-roam-reap-"));
			const { env } = home(base);
			const terms = join(base, "terms");
			const survived = join(base, "survived");
			const ready = join(base, "ready.json");
			// A helper in the job's own group that outlives SIGTERM for 7 s, then says so; the next job runs 8.5 s (the
			// SIGKILL comes 5 s after the SIGTERM).
			const helper = `const fs = require("node:fs");
				process.on("SIGTERM", () => {
					fs.appendFileSync(${JSON.stringify(terms)}, "TERM\\n");
					setTimeout(() => fs.writeFileSync(${JSON.stringify(survived)}, "alive"), 7000);
				});
				fs.writeFileSync(${JSON.stringify(ready)}, JSON.stringify({ helper: process.pid }));
				${IDLE};`;
			const first = join(base, "a.test.mjs");
			writeFileSync(
				first,
				`import { spawn } from "node:child_process";
				import { test } from "node:test";
				test("leaves a helper", async () => {
					spawn(process.execPath, ["-e", ${JSON.stringify(helper)}], { stdio: "ignore" });
					await new Promise(() => setInterval(() => {}, 1000));
				});`,
			);
			const second = join(base, "b.test.mjs");
			writeFileSync(
				second,
				`import { test } from "node:test";
				test("waits", () => new Promise((resolve) => setTimeout(resolve, 8500)));`,
			);
			try {
				const run = spawnSync(
					process.execPath,
					[RUNNER, "--serial", "--no-page", "--file-timeout", "10", relative(ROAM, first), relative(ROAM, second)],
					{ cwd: ROAM, env, encoding: "utf8", timeout: 60_000 },
				);
				assert.ifError(run.error);
				assert.ok(existsSync(ready), run.stdout);
				assert.match(run.stdout, /a\.test\.mjs .*timed out/);
				assert.equal(readFileSync(terms, "utf8"), "TERM\n", "one SIGTERM");
				assert.equal(existsSync(survived), false, "ended a grace after its SIGTERM, not at the run's end");
			} finally {
				rmSync(base, { recursive: true, force: true });
			}
		},
	);

	it("a job stopped at its limit and then by the runner's stop gets one SIGTERM", async () => {
		const base = mkdtempSync(join(tmpdir(), "pi-roam-reap-"));
		const { env } = home(base);
		const terms = join(base, "terms");
		const ready = join(base, "ready.json");
		let job: Started | undefined;
		const file = join(base, "holds.test.mjs");
		// It outlives SIGTERM, saying each one it gets.
		writeFileSync(
			file,
			`import { appendFileSync, writeFileSync } from "node:fs";
			import { test } from "node:test";
			test("holds on", async () => {
				process.on("SIGTERM", () => appendFileSync(${JSON.stringify(terms)}, "TERM\\n"));
				writeFileSync(${JSON.stringify(ready)}, JSON.stringify({ job: process.pid }));
				await new Promise(() => setInterval(() => {}, 1000));
			});`,
		);
		const runner = spawn(process.execPath, [RUNNER, relative(ROAM, file), "--no-page", "--file-timeout", "2"], {
			cwd: ROAM,
			env,
			stdio: "ignore",
		});
		try {
			({ job } = await startedIn(ready));
			// Stopped at its limit, it lives on: then the runner is stopped.
			while (!existsSync(terms)) await new Promise((resolve) => setTimeout(resolve, 20));
			const exited = once(runner, "exit", { signal: AbortSignal.timeout(30_000) });
			runner.kill("SIGTERM");
			assert.deepEqual(await exited, [124, null]);
			await gone(job);
			assert.equal(readFileSync(terms, "utf8"), "TERM\n");
		} finally {
			runner.kill("SIGKILL");
			endAll([job]);
			rmSync(base, { recursive: true, force: true });
		}
	});

	it("a stale run's launched copy ends before its folder goes; a live run, a link and its target are left", async () => {
		const base = mkdtempSync(join(tmpdir(), "pi-roam-reap-"));
		const { env, root } = home(base);
		const install = installIn(join(base, "copy"));
		const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
		const copies: Record<string, Started>[] = [];
		const copy = async (folder: string, seen?: string): Promise<Record<string, Started>> => {
			mkdirSync(join(folder, "data"), { recursive: true });
			const pids = join(base, `${copies.length}.json`);
			spawn(process.execPath, supervisorArgs(install, folder), {
				cwd: base,
				env: {
					PATH: process.env.PATH,
					PI_ROAM_STANDIN_PIDS: pids,
					...(seen ? { PI_ROAM_STANDIN_SEEN: seen } : {}),
				},
				detached: true,
				stdio: "ignore",
			}).unref();
			// Written once it handles SIGTERM.
			const started = await startedIn(pids);
			copies.push(started);
			return started;
		};
		try {
			// Use a pid that has exited. macOS ps rejects an out-of-range pid, leaving the owner's status unknown.
			const owner = spawnSync(process.execPath, ["--version"], { timeout: 15_000 });
			assert.ifError(owner.error);
			assert.equal(owner.status, 0);
			const stale = join(root, "run-old");
			mkdirSync(stale);
			writeFileSync(join(stale, "owner"), `${owner.pid} 1\n`);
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

			await gone(staleCopy.supervisor);
			await gone(staleCopy.server);
			assert.equal(readFileSync(seen, "utf8"), "true", "ended while its folder was still there");
			assert.equal(existsSync(stale), false);
			assert.equal(existsSync(aged), false);
			assert.ok(existsSync(join(live, "owner")), "the live run keeps its folder");
			assert.ok(existsSync(join(root, "run-link")) && existsSync(target), "the link and its target are left");
			for (const each of [liveCopy, targetCopy]) {
				assert.ok(runs(each.supervisor) && runs(each.server), "a live run's or the link target's copy runs on");
			}
		} finally {
			endAll(copies.flatMap((each) => Object.values(each)));
			rmSync(base, { recursive: true, force: true });
		}
	});

	it("a SIGTERM to a caller of setTestTemp (the mutation runner) ends its launched copy and removes its folder", async () => {
		const base = mkdtempSync(join(tmpdir(), "pi-roam-reap-"));
		const { env } = home(base);
		const install = installIn(join(base, "copy"));
		const pids = join(base, "pids.json");
		let started: Record<string, Started> = {};
		const caller = spawn(
			process.execPath,
			[
				"--input-type=module",
				"-e",
				`import { spawn } from "node:child_process";
				import { join } from "node:path";
				import { setTestTemp } from ${JSON.stringify(TEST_TEMP)};
				const folder = setTestTemp();
				const install = ${JSON.stringify(install)};
				const args = [join(install, "src", "supervisor.ts"), join(folder, "data"), join(folder, "state"), join(install, "src", "bin.ts"), "server"];
				spawn(process.execPath, args, { detached: true, stdio: "ignore", env: { PATH: process.env.PATH, PI_ROAM_STANDIN_PIDS: ${JSON.stringify(pids)} } }).unref();
				process.send(folder);
				setTimeout(() => {}, ${LIFE_MS});`,
			],
			{ cwd: base, env, stdio: ["ignore", "ignore", "inherit", "ipc"] },
		);
		try {
			const [folder] = (await once(caller, "message")) as [string];
			started = await startedIn(pids);
			const exited = once(caller, "exit");
			caller.kill("SIGTERM");
			assert.deepEqual(await exited, [124, null]);
			await gone(started.supervisor);
			await gone(started.server);
			assert.equal(existsSync(folder), false);
		} finally {
			caller.kill("SIGKILL");
			endAll(Object.values(started));
			rmSync(base, { recursive: true, force: true });
		}
	});

	it("a Node tool given a supervisor's path and a path in the run is not a launched copy", async () => {
		const base = mkdtempSync(join(tmpdir(), "pi-roam-reap-"));
		const run = join(base, "run-x");
		mkdirSync(run);
		const tool = spawn(
			process.execPath,
			["-e", `process.send("ready"); ${IDLE}`, join(base, "checkout", "src", "supervisor.ts"), join(run, "data")],
			{ cwd: base, env: {}, stdio: ["ignore", "ignore", "ignore", "ipc"] },
		);
		let started: Started | undefined;
		try {
			await once(tool, "message");
			started = { pid: tool.pid ?? 0, start: startOf(tool.pid ?? 0) };
			endRun(run, { graceMs: 200 });
			assert.ok(runs(started), "the tool runs on");
		} finally {
			tool.kill("SIGKILL");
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
			const base = mkdtempSync(join(tmpdir(), "pi-roam-reap-"));
			const run = join(base, "run-x");
			mkdirSync(run);
			const pidFile = join(base, "pid");
			const program = `require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, JSON.stringify({ program: process.pid })); ${IDLE}`;
			const terminal: ChildProcess = spawn(
				"script",
				["-qfc", `env TMPDIR=${run} ${process.execPath} -e '${program}'`, "/dev/null"],
				{ stdio: "ignore", detached: true },
			);
			let started: Record<string, Started> = {};
			try {
				started = await startedIn(pidFile);
				endRun(run, { graceMs: 200 });
				assert.ok(runs(started.program), "the program on the terminal runs on");
			} finally {
				endAll(Object.values(started));
				terminal.kill("SIGKILL");
				rmSync(base, { recursive: true, force: true });
			}
		},
	);
});

describe("which processes a run's end takes", () => {
	const folder = (): string => mkdtempSync(join(tmpdir(), "pi-roam-reap-run-"));
	/** An install's root, in this system's separators. */
	const install = join(sep, "p4");

	it("only the run's environment, a launched copy and their descendants, never a mention or a terminal", () => {
		const run = folder();
		const supervisor = join(install, "src", "supervisor.ts");
		const copy = ["node", ...supervisorArgs(install, run)];
		const release = [
			"node",
			join(install, "dist", "supervisor.js"),
			join(run, "data"),
			join(run, "state"),
			join(install, "dist", "pi-roam.js"),
			"server",
			"--port",
			"8080",
		];
		const processes = table(
			new Map<number, Partial<Seen>>([
				[901, { args: ["sh", "-c", `tail -f ${join(run, "case", "log")}; echo done`] }],
				[902, { ppid: 901 }],
				[903, { env: [`OLDPWD=${join(run, "case")}`, `PWD=${run}`] }],
				[904, { args: ["editor", join(sep, "other", run, "notes")] }],
				[905, { env: [`TMPDIR=${run}`] }],
				[906, { env: [`TMPDIR=${run}2`] }],
				[907, { args: copy }],
				[908, { ppid: 907 }],
				[909, { ppid: 908, pgid: 909 }],
				[910, { env: [`TMPDIR=${run}`], tty: true }],
				[911, { args: ["node", supervisor, join(sep, "elsewhere", "data"), join(run, "state"), "server"] }],
				[912, { env: [`PI_ROAM_TEST_JOB=${join(run, "job-3")}`] }],
				[913, { env: [`PI_ROAM_TEST_JOB=${join(run, "notes")}`] }],
				[914, { args: ["diff", supervisor, join(run, "copy", "src", "supervisor.ts")] }],
				[915, { args: ["node", "-e", "", supervisor, join(run, "data"), join(run, "state")] }],
				[916, { args: ["editor", join(install, "dist", "supervisor.js"), join(run, "out.log")] }],
				[917, { args: [...copy.slice(0, -1), "status"] }],
				[918, { args: release }],
				[919, { args: [...release.slice(0, 4), join(sep, "other", "dist", "pi-roam.js"), "server"] }],
				[920, { args: [...release, "--host", "0.0.0.0", "--public-host", "pi.example.com:8443"] }],
				[921, { args: [...release.slice(0, 6), "--public-host", "pi.example.com", "--host", "0.0.0.0"] }],
				[922, { args: [...release, "--host", "192.168.1.5"] }],
				[923, { args: [...release, "--other", "x"] }],
			]),
		);
		assert.deepEqual(endRun(run, { table: processes, graceMs: 0 }), []);
		assert.deepEqual(
			processes.sent.map(([pid]) => pid).sort(),
			[905, 907, 908, 909, 912, 918, 920],
			"a mention (args, OLDPWD/PWD, a longer folder's name, another job mark), a terminal, a copy of another " +
				"folder, a command shaped otherwise (flags out of order, a value or a flag the start never hands): none",
		);
		assert.equal(existsSync(run), false);
	});

	it("a pid reused between the scan and the signal is not signalled", () => {
		const marker = join(sep, "run-x", "job-1");
		const processes = table(new Map([[907, { env: [`PI_ROAM_TEST_JOB=${marker}`], start: "1" }]]));
		const startsOf = processes.startsOf;
		// Between the listing and the signal, 907 ended and another process took its pid.
		processes.startsOf = (pids) => new Map([...(startsOf(pids) ?? [])].map(([pid]) => [pid, "2"]));
		endJobLeftovers(marker, processes);
		assert.deepEqual(processes.sent, []);
	});

	it("a reused pid cannot donate a new unrelated child to a timed-out job", () => {
		const marker = join(sep, "run-a", "job-4");
		const processes = new Map<number, Partial<Seen>>([
			[20001, { env: [`PI_ROAM_TEST_JOB=${marker}`] }],
			[20002, { ppid: 20001, start: "3" }],
		]);
		const stand = table(processes);
		const startsOf = stand.startsOf;
		// 20001 as listed ended; its pid's new holder started 20002.
		stand.startsOf = (pids) =>
			new Map([...(startsOf(pids) ?? [])].map(([pid, start]) => [pid, pid === 20001 ? "2" : start]));
		endJobLeftovers(marker, stand);
		assert.deepEqual(stand.sent, []);
	});

	it("a later target reused during the signal loop is spared", () => {
		const marker = join(sep, "run-b", "job-3");
		const processes = new Map<number, Partial<Seen>>([
			[20001, { env: [`PI_ROAM_TEST_JOB=${marker}`] }],
			[20002, { env: [`PI_ROAM_TEST_JOB=${marker}`] }],
		]);
		const stand = table(processes, { ends: false });
		const signal = stand.signal;
		// As 20001 gets its signal, 20002 ends and another process takes its pid.
		stand.signal = (pid, name) => {
			signal(pid, name);
			if (pid === 20001) processes.set(20002, { start: "2" });
		};
		assert.equal(endJobLeftovers(marker, stand).sent, 1);
		assert.deepEqual(stand.sent, [[20001, "SIGTERM"]]);
	});

	it("a timed-out job's leftover child stays a target after its parent ends", () => {
		const marker = join(sep, "run-y", "job-1");
		const processes = new Map<number, Partial<Seen>>([
			[908, { env: [`PI_ROAM_TEST_JOB=${marker}`] }],
			[909, { ppid: 908 }],
		]);
		const stand = table(processes, { ends: false });
		// No grace: escalation is due at once.
		const leftovers = endJobLeftovers(marker, stand, 0);
		assert.equal(leftovers.sent, 2);
		assert.deepEqual(stand.sent, [
			[908, "SIGTERM"],
			[909, "SIGTERM"],
		]);
		// 908 ended; init took 909.
		processes.delete(908);
		processes.set(909, { ppid: 1 });
		stand.sent.length = 0;
		assert.equal(leftovers.escalate(), undefined);
		assert.deepEqual(stand.sent, [[909, "SIGKILL"]]);
	});

	it("a process first seen on the job escalation pass gets a grace of its own", () => {
		const marker = join(sep, "run-w", "job-1");
		const processes = new Map<number, Partial<Seen>>();
		const stand = table(processes, { ends: false });
		const leftovers = endJobLeftovers(marker, stand, 5000);
		assert.equal(leftovers.sent, 0);
		// It shows up only by the escalation.
		processes.set(1014, { env: [`PI_ROAM_TEST_JOB=${marker}`] });
		const next = leftovers.escalate();
		assert.deepEqual(stand.sent, [[1014, "SIGTERM"]]);
		assert.ok(next !== undefined && next > 0 && next <= 5000, `its SIGKILL due in ${next} ms`);
	});

	it("a process its job's stop already sent SIGTERM is not sent another", () => {
		const marker = join(sep, "run-z", "job-1");
		const stand = table(new Map([[913, { env: [`PI_ROAM_TEST_JOB=${marker}`], pgid: 913 }]]), { ends: false });
		// The job's process group, stopped at its limit.
		signalGroup(913, "SIGTERM", stand);
		assert.equal(endJobLeftovers(marker, stand).sent, 0);
		assert.deepEqual(stand.sent, [[-913, "SIGTERM"]]);
	});

	it("a process sent SIGTERM a grace ago gets SIGKILL at once from the run's end", () => {
		const run = folder();
		const stand = table(new Map([[920, { env: [`TMPDIR=${run}`] }]]));
		// A timed-out job's leftover, sent SIGTERM 10 s before the run ends.
		const before = new Map([[920, { start: "1", at: Date.now() - 10_000 }]]);
		endRun(run, { table: stand, graceMs: 5000, before });
		assert.deepEqual(stand.sent, [[920, "SIGKILL"]]);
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
				left?.map((seen) => seen.pid),
				[915],
			);
			assert.ok(stand.sent.some(([, signal]) => signal === "SIGKILL"));
			assert.ok(existsSync(run), "kept for the next run to try again");
			assert.match(lines.join("\n"), /1 process under .* did not end \(pids 915\)/);
		} finally {
			rmSync(run, { recursive: true, force: true });
		}
	});

	it(
		"a folder a killed test left read-only goes too",
		{ skip: process.getuid?.() === 0 && "root writes anywhere" },
		() => {
			const run = folder();
			const kept = join(run, "data", "plugin-sources");
			mkdirSync(join(kept, "quiz"), { recursive: true });
			writeFileSync(join(kept, "quiz", "plugin.json"), "{}");
			chmodSync(join(kept, "quiz"), 0o500);
			chmodSync(kept, 0o500);
			assert.deepEqual(endRun(run, { table: table(new Map()), graceMs: 0 }), []);
			assert.equal(existsSync(run), false);
		},
	);

	it("a folder whose processes can't be told stays", () => {
		const run = folder();
		try {
			const stand = table(new Map([[916, { env: [`TMPDIR=${run}`] }]]));
			stand.startsOf = () => undefined;
			assert.equal(endRun(run, { table: stand, graceMs: 0 }), undefined);
			assert.deepEqual(stand.sent, []);
			assert.ok(existsSync(run));
		} finally {
			rmSync(run, { recursive: true, force: true });
		}
	});

	it("a failed parent identity check does not allow SIGKILL through a reused parent", () => {
		const run = folder();
		try {
			const rows = new Map<number, Partial<Seen>>([
				[19001, { env: [`TMPDIR=${run}`] }],
				[19002, { ppid: 19001, start: "3" }],
			]);
			const stand = table(rows, { ends: false });
			let sweeps = 0;
			const list = stand.list;
			// Listed once; 19001's pid has a new holder (start 2), and the check of both at once fails.
			stand.list = (withArgs) => (sweeps++ === 0 ? list(withArgs) : []);
			stand.startsOf = (pids) =>
				pids.length > 1 ? undefined : new Map(pids.map((pid) => [pid, pid === 19001 ? "2" : "3"]));
			endRun(run, { table: stand, graceMs: 0 });
			assert.deepEqual(stand.sent, []);
			// The same through a timed-out job's SIGKILL.
			const marker = join(run, "job-1");
			rows.set(19001, { env: [`PI_ROAM_TEST_JOB=${marker}`] });
			sweeps = 0;
			stand.list = list;
			endJobLeftovers(marker, stand).escalate();
			assert.deepEqual(stand.sent, []);
		} finally {
			rmSync(run, { recursive: true, force: true });
		}
	});
});

describe("which run folders are stale", () => {
	/**
	 * Whether a run folder whose owner file says `owner` survives the next run's start, the owner's start as the
	 * system says it `observed` (`null`: gone; `undefined`: it can't tell).
	 */
	const kept = (owner: string | "unreadable", observed: string | null | undefined): boolean => {
		const base = mkdtempSync(join(tmpdir(), "pi-roam-reap-"));
		try {
			const { env, root } = home(base);
			const run = join(root, "run-live");
			mkdirSync(run);
			if (owner === "unreadable") mkdirSync(join(run, "owner"));
			else writeFileSync(join(run, "owner"), owner);
			const starts =
				observed === undefined
					? "undefined"
					: observed === null
						? "new Map()"
						: `new Map(pids.map((pid) => [pid, ${JSON.stringify(observed)}]))`;
			setTestTempIn(base, env, `{ list: () => [], startsOf: (pids) => ${starts}, signal: () => {} }`);
			return existsSync(run);
		} finally {
			rmSync(base, { recursive: true, force: true });
		}
	};

	it("a live owner with a ps lstart timestamp keeps its run", () => {
		const stamp = "Mon Dec  1 10:00:00 2025";
		assert.equal(kept(`1234 ${stamp}\n`, stamp), true);
	});

	it("an owner gone or replaced on its pid doesn't keep its run", () => {
		assert.equal(kept("1234 10\n", "11"), false);
		assert.equal(kept("1234 10\n", null), false);
	});

	it("an owner file that can't be read or parsed, or an owner that can't be checked, keeps its run", () => {
		assert.equal(kept("1234 not-a-start\n", "10"), true);
		assert.equal(kept("", "10"), true);
		assert.equal(kept("unreadable", "10"), true);
		assert.equal(kept("1234 10\n", undefined), true);
	});

	it("an owner without a start (Windows) keeps its run while its pid runs", () => {
		assert.equal(kept(`${process.pid} -\n`, undefined), true);
		assert.equal(kept("999999999 -\n", undefined), false);
	});
});

describe("macOS's ps answers", () => {
	/**
	 * Whether a run folder whose owner file says `owner` survives the next run's start as on macOS, `ps` answering
	 * with `answer` (code of a function from its arguments to `{ status, stdout, stderr }`); no signal is sent.
	 */
	const startAsMac = (owner: string, answer: string): { kept: boolean; stderr: string } => {
		const base = mkdtempSync(join(tmpdir(), "pi-roam-reap-"));
		try {
			const dir = join(base, "home");
			const run = join(dir, "Library", "Caches", "pi-roam-tests", "run-live");
			mkdirSync(run, { recursive: true });
			writeFileSync(join(run, "owner"), owner);
			const preload = join(base, "mac.mjs");
			writeFileSync(
				preload,
				`import cp from "node:child_process";
				import { syncBuiltinESMExports } from "node:module";
				Object.defineProperty(process, "platform", { value: "darwin" });
				const answer = ${answer};
				cp.spawnSync = (command, args) => ({ error: undefined, signal: null, ...answer(args) });
				process.kill = () => true;
				syncBuiltinESMExports();`,
			);
			const start = spawnSync(
				process.execPath,
				[
					"--import",
					pathToFileURL(preload).href,
					"--input-type=module",
					"-e",
					`import { setTestTemp } from ${JSON.stringify(TEST_TEMP)}; setTestTemp();`,
				],
				{ env: { PATH: process.env.PATH, HOME: dir, USERPROFILE: dir }, encoding: "utf8", timeout: 30_000 },
			);
			assert.ifError(start.error);
			assert.equal(start.status, 0, start.stderr);
			return { kept: existsSync(run), stderr: start.stderr };
		} finally {
			rmSync(base, { recursive: true, force: true });
		}
	};
	const kept = (owner: string, answer: string): boolean => startAsMac(owner, answer).kept;
	const LIVE = "1234 Mon Dec  1 10:00:00 2025\n";

	it("a ps error with diagnostics does not remove a live run", () => {
		const failed = `{ status: 1, stdout: "", stderr: "ps: sysctl: Cannot allocate memory\\n" }`;
		// The owner's check fails with a diagnostic, the listing works; then both fail.
		assert.equal(
			kept(LIVE, `(args) => args.includes("-p") ? ${failed} : { status: 0, stdout: "", stderr: "" }`),
			true,
		);
		assert.equal(kept(LIVE, `() => (${failed})`), true);
	});

	it("a silent ps -p that lists none says the owner is gone", () => {
		const answer = `(args) => ({ status: args.includes("-p") ? 1 : 0, stdout: "", stderr: "" })`;
		assert.equal(kept(LIVE, answer), false);
	});

	it("another user's negative uid in the ps listing still lets a stale run be removed", () => {
		const row = "-2 4321 1 4321 ?? S Mon Dec  1 10:00:00 2025 /usr/bin/example";
		const answer = `(args) => args.includes("-p") ? { status: 1, stdout: "", stderr: "" } : { status: 0, stdout: "${row}\\n", stderr: "" }`;
		assert.equal(kept(LIVE, answer), false);
	});

	it("ps output it can't read is no answer that the owner is gone", () => {
		const answer = `(args) => ({ status: 0, stdout: args.includes("-p") ? "garbage\\n" : "", stderr: "" })`;
		assert.equal(kept(LIVE, answer), true);
	});

	it("a listing's row it can't read is not shown in the warning", () => {
		const answer = `(args) => args.includes("-p") ? { status: 1, stdout: "", stderr: "" } : { status: 0, stdout: "a row with SOMEONE_ELSES_COMMAND\\n", stderr: "" }`;
		const { kept, stderr } = startAsMac(LIVE, answer);
		assert.equal(kept, true);
		assert.match(stderr, /ps returned an unreadable process row/);
		assert.doesNotMatch(stderr, /SOMEONE_ELSES_COMMAND/);
	});

	it("a stale run whose processes can't be listed keeps its folder", () => {
		const answer = `(args) => args.includes("-p") ? { status: 1, stdout: "", stderr: "" } : { status: 1, stdout: "", stderr: "ps: failed\\n" }`;
		assert.equal(kept(LIVE, answer), true);
	});
});

describe("on Windows", { skip: process.platform === "win32" ? false : "Windows only" }, () => {
	it("a run's end signals nothing and removes its folder", () => {
		const base = mkdtempSync(join(tmpdir(), "pi-roam-reap-"));
		try {
			const { env, root } = home(base);
			setTestTempIn(base, env);
			assert.deepEqual(readdirSync(root), []);
		} finally {
			rmSync(base, { recursive: true, force: true });
		}
	});
});
