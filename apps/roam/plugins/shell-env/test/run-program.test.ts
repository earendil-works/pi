// The one runner (`run-program.ts`) on this machine: what a program prints and its exit code, both outputs bounded, a
// program ignoring TERM and a descendant of another process group holding its output killed at the deadline (the call
// settles at it, and the descendant stops printing), the caller's signal killing a running program (and refusing one
// before it starts), the caller's texts only in every failure (never the command or what it printed).

import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { eventually } from "../../../test/until.ts";
import { ProgramFailed, type ProgramOptions, runProgram } from "../run-program.ts";

/** Texts no command or output holds: a failure's message is one of them. */
const TEXTS = {
	start: "test: could not start",
	long: "test: took too long",
	much: "test: printed too much",
	stopped: "test: stopped",
} as const;

describe("a program run", { skip: process.platform === "win32" }, () => {
	let home: string;
	let options: ProgramOptions;

	beforeEach(async () => {
		home = await mkdtemp(join(tmpdir(), "pi-roam-run-program-"));
		options = { env: { PATH: process.env.PATH }, cwd: home, timeoutMs: 5_000, maxBytes: 1024, texts: TEXTS };
	});

	afterEach(async () => {
		await rm(home, { recursive: true, force: true });
	});

	/** Writes executable script `name` with `body` under `/bin/sh` and answers its path. */
	const script = async (name: string, body: string) => {
		const path = join(home, name);
		await writeFile(path, `#!/bin/sh\n${body}\n`);
		await chmod(path, 0o755);
		return path;
	};

	/** Whether process `pid` is still running. */
	const alive = (pid: number) => {
		try {
			process.kill(pid, 0);
			return true;
		} catch {
			return false;
		}
	};

	it("answers what the program printed and its exit code, in its working folder, its input closed", async () => {
		const path = await script("run.sh", 'pwd; read line || echo "no input" >&2; exit 3');
		const output = await runProgram(path, [], options);
		assert.equal(output.code, 3);
		assert.equal(output.stdout.toString("utf8").trim(), await realpath(home));
		assert.equal(output.stderr.toString("utf8"), "no input\n");
	});

	it("refuses a program printing more than its bound on either output, with the caller's text", async () => {
		for (const to of ["", " >&2"]) {
			const path = await script(`much${to === "" ? "out" : "err"}.sh`, `head -c 4096 /dev/zero${to}; sleep 30`);
			await assert.rejects(runProgram(path, [], options), (error: Error) => error.message === TEXTS.much);
		}
	});

	it("kills a program ignoring TERM at the deadline, settling at it, with the caller's text only", async () => {
		const path = await script("slow.sh", "trap '' TERM; echo sk-secret-output; sleep 30");
		const started = performance.now();
		await assert.rejects(runProgram(path, ["sk-secret-arg"], { ...options, timeoutMs: 200 }), (error: Error) => {
			assert.equal(error.message, TEXTS.long);
			return true;
		});
		assert.ok(performance.now() - started < 5_000, "settled at the deadline, not at the program's end");
	});

	it("drops a program that ran too long whole: a descendant of another process group holding its output stops printing", async () => {
		const pidFile = join(home, "pid");
		// The descendant leaves the program's process group (the kill misses it) and keeps the output pipe, printing on.
		const path = await script(
			"held.sh",
			`perl -e 'setpgrp(0, 0); open(my $f, ">", "${pidFile}"); print $f $$; close $f; $| = 1; while (1) { print "x"; select(undef, undef, undef, 0.05) }' &\nsleep 30`,
		);
		await assert.rejects(
			runProgram(path, [], { ...options, timeoutMs: 1_000, maxBytes: 1024 * 1024 }),
			(error: Error) => error.message === TEXTS.long,
		);
		const pid = Number(await readFile(pidFile, "utf8"));
		// Its pipe destroyed, its next write fails (EPIPE, SIGPIPE): it ends.
		await eventually(
			async () => alive(pid),
			(running) => !running,
		);
	});

	it("kills a running program when the caller's signal ends, and refuses one before it starts", async () => {
		const pidFile = join(home, "pid");
		const path = await script("wait.sh", `echo $$ > '${pidFile}'; sleep 30`);
		const stop = new AbortController();
		const run = runProgram(path, [], { ...options, timeoutMs: 30_000, signal: stop.signal });
		const pid = await eventually(
			() => readFile(pidFile, "utf8").then(Number, () => 0),
			(found) => found > 0,
		);
		stop.abort();
		await assert.rejects(run, (error: Error) => error.message === TEXTS.stopped);
		await eventually(
			async () => alive(pid),
			(running) => !running,
		);
		await assert.rejects(
			runProgram(path, [], { ...options, signal: AbortSignal.abort() }),
			(error: Error) => error.message === TEXTS.stopped,
		);
	});

	it("rejects a program that can't start with the caller's text", async () => {
		await assert.rejects(
			runProgram(join(home, "missing"), [], options),
			(error: Error) => error.message === TEXTS.start,
		);
	});
});

describe("a program run's failure", { skip: process.platform === "win32" }, () => {
	it("says why as data, with the caller's text for it", async () => {
		const options: ProgramOptions = { env: {}, cwd: tmpdir(), timeoutMs: 5_000, maxBytes: 1024, texts: TEXTS };
		await assert.rejects(
			runProgram("/no/such/program", [], options),
			(error) => error instanceof ProgramFailed && error.reason === "start" && error.message === TEXTS.start,
		);
		// Refused by Node before it starts (a NUL in an argument): the same failure, the caller's text.
		await assert.rejects(
			runProgram("/bin/sh", ["-c", "true\u0000"], options),
			(error) => error instanceof ProgramFailed && error.reason === "start" && error.message === TEXTS.start,
		);
		const stopped = new AbortController();
		stopped.abort();
		await assert.rejects(
			runProgram("/bin/sh", ["-c", "true"], { ...options, signal: stopped.signal }),
			(error) => error instanceof ProgramFailed && error.reason === "stopped",
		);
	});
});
