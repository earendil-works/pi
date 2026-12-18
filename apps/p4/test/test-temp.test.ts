// The run's temporary folder and its processes (`scripts/test-temp.ts`, `scripts/test.ts`): what a run started under its
// folder ends before the folder goes, also a detached process a timed-out job left (a launched copy's supervisor
// leaves the job's process group); a stale run's processes end before its folder is removed; nothing outside a run's
// folder is touched.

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
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const P4 = fileURLToPath(new URL("..", import.meta.url));
const RUNNER = fileURLToPath(new URL("../scripts/test.ts", import.meta.url));
const TEST_TEMP = pathToFileURL(fileURLToPath(new URL("../scripts/test-temp.ts", import.meta.url))).href;

/** A Node process that waits for ever: `args` on its command line, in `cwd`, alone in a session of its own. */
function idle(cwd: string, args: readonly string[], env: NodeJS.ProcessEnv = { PATH: process.env.PATH }): ChildProcess {
	const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 60000)", ...args], {
		cwd,
		env,
		detached: true,
		stdio: "ignore",
	});
	child.unref();
	return child;
}

/** Whether `pid` still runs (a process this test did not start: init reaps it). */
function runs(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** Waits until `pid` no longer runs; fails after 15 s. */
async function gone(pid: number): Promise<void> {
	const deadline = Date.now() + 15_000;
	while (runs(pid)) {
		assert.ok(Date.now() < deadline, `process ${pid} still runs`);
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
}

/** The environment of a nested run: not a child of this test run, its cache folder (and so its runs) under `cache`. */
function nestedEnv(cache: string): NodeJS.ProcessEnv {
	const { NODE_TEST_CONTEXT: _, P4_FACET_CACHE: __, P4_TEST_JOB: ___, ...env } = process.env;
	return { ...env, XDG_CACHE_HOME: cache };
}

describe("the run's processes", () => {
	it("end at the run's end, a timed-out job's detached ones too; one outside the run's folder runs on", async () => {
		const base = mkdtempSync(join(tmpdir(), "p4-reap-"));
		const cache = join(base, "cache");
		const outside = idle(base, [join(cache, "p4-tests")]);
		try {
			const file = join(base, "leaves.test.mjs");
			// Two detached processes, then a hang past the file's limit: one in the run's folder with no environment of
			// the run's, one outside it with the job's environment (on Linux the job's own leftover, ended at its stop).
			writeFileSync(
				file,
				`import { spawn } from "node:child_process";
				import { writeFileSync } from "node:fs";
				import { tmpdir } from "node:os";
				import { test } from "node:test";
				const idle = (cwd, args, env) => {
					const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 60000)", ...args], { cwd, env, detached: true, stdio: "ignore" });
					child.unref();
					return child.pid;
				};
				test("leaves processes", async () => {
					const pids = { inFolder: idle(tmpdir(), [tmpdir()], { PATH: process.env.PATH }), ofJob: idle(${JSON.stringify(base)}, [], process.env) };
					writeFileSync(${JSON.stringify(join(base, "pids.json"))}, JSON.stringify(pids));
					setInterval(() => {}, 60000);
					await new Promise(() => {});
				});`,
			);
			const logs = join(base, "logs");
			const run = spawnSync(
				process.execPath,
				[RUNNER, relative(P4, file), "--no-page", "--file-timeout", "3", "--logs", logs],
				{ cwd: P4, env: nestedEnv(cache), encoding: "utf8", timeout: 90_000 },
			);
			assert.ifError(run.error);
			assert.equal(run.status, 1, run.stdout + run.stderr);
			assert.match(run.stdout, /timed out/);
			const pids = JSON.parse(readFileSync(join(base, "pids.json"), "utf8")) as { inFolder: number; ofJob: number };
			await gone(pids.inFolder);
			// Elsewhere no process says its environment: the job's leftover outside the folder isn't found.
			if (process.platform === "linux") await gone(pids.ofJob);
			else process.kill(pids.ofJob, "SIGKILL");
			assert.match(run.stderr, /p4 tests: ended \d+ process(es)? left under /);
			if (process.platform === "linux") {
				const log = readFileSync(join(logs, readdirSync(logs)[0]), "utf8");
				assert.match(log, /^✖ p4 tests: ended 1 process the job left running$/m);
			}
			assert.deepEqual(
				readdirSync(join(cache, "p4-tests")).filter((name) => name.startsWith("run-")),
				[],
				"the run's folder removed",
			);
			assert.equal(outside.exitCode, null);
			assert.ok(outside.pid !== undefined && runs(outside.pid), "the process outside the run's folder runs on");
		} finally {
			outside.kill("SIGKILL");
			rmSync(base, { recursive: true, force: true });
		}
	});

	it("of a stale run end before its folder is removed; a fresh run's whose name begins the same runs on", async () => {
		const base = mkdtempSync(join(tmpdir(), "p4-reap-"));
		const cache = join(base, "cache");
		const stale = join(cache, "p4-tests", "run-old");
		const fresh = join(cache, "p4-tests", "run-old2");
		mkdirSync(stale, { recursive: true });
		mkdirSync(fresh);
		const seen = join(base, "seen");
		// It says, as it gets its SIGTERM, whether its run's folder is still there.
		const staleChild = spawn(
			process.execPath,
			[
				"-e",
				`process.on("SIGTERM", () => { require("node:fs").writeFileSync(${JSON.stringify(seen)}, String(require("node:fs").existsSync(${JSON.stringify(stale)}))); process.exit(0); }); setInterval(() => {}, 60000);`,
				stale,
			],
			{ cwd: stale, env: { PATH: process.env.PATH }, detached: true, stdio: "ignore" },
		);
		const freshChild = idle(fresh, [fresh]);
		try {
			const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
			utimesSync(stale, twoDaysAgo, twoDaysAgo);
			const ended = once(staleChild, "exit", { signal: AbortSignal.timeout(15_000) });
			const run = spawnSync(
				process.execPath,
				["--input-type=module", "-e", `import { setTestTemp } from ${JSON.stringify(TEST_TEMP)}; setTestTemp();`],
				{ cwd: base, env: nestedEnv(cache), encoding: "utf8", timeout: 60_000 },
			);
			assert.ifError(run.error);
			assert.equal(run.status, 0, run.stderr);
			await ended;
			assert.equal(readFileSync(seen, "utf8"), "true", "ended while its folder was still there");
			assert.equal(existsSync(stale), false);
			assert.equal(existsSync(fresh), true);
			assert.equal(freshChild.exitCode, null);
			assert.ok(freshChild.pid !== undefined && runs(freshChild.pid), "the fresh run's process runs on");
		} finally {
			staleChild.kill("SIGKILL");
			freshChild.kill("SIGKILL");
			rmSync(base, { recursive: true, force: true });
		}
	});
});
