// This device's programs on Node (`node-process.ts`), the mode without a daemon: a program runs directly in its folder
// with its variables, piped both ways, its exit code once its output was read; when it exits, what it left running in
// its process group goes with it (a wrapper such as `npx`); `close` kills it and its group and rejects `exited`, and
// after its exit signals nothing; a signal's end answers 128 + its number; a descendant of another group holding its
// output holds up no end; a program or folder that is missing fails the start; closing the programs kills those
// running (their ends lost) and refuses new ones. A worker killed hard (SIGKILL, in a stand-in worker process of its
// own, `programs-host.ts`) takes its program along, one that ignores its input's end and SIGTERM, and the child it
// started: the watchdog kills their group. On Windows, which has no process groups, a start is refused.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { talked } from "../../../test/program.ts";
import { eventually } from "../../../test/until.ts";
import { NodeProcesses } from "../node-process.ts";

let dir: string;
let programs: NodeProcesses;

beforeEach(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-node-process-")));
	programs = new NodeProcesses();
});

afterEach(async () => {
	programs.close();
	await rm(dir, { recursive: true, force: true });
});

/** Whether process `pid` still runs. */
function running(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** Starts a shell running `script` in the folder; its stdout lines collected in `lines`. */
async function shell(script: string, lines: string[] = []) {
	return programs.start(dir, {
		argv: ["sh", "-c", script],
		onStdout: (bytes) => lines.push(...new TextDecoder().decode(bytes).split("\n").filter(Boolean)),
	});
}

describe("a program on Node", { skip: process.platform === "win32" }, () => {
	it("runs in its folder with its variables, piped both ways, its exit code once its output was read", async () => {
		const { output, code } = await talked((options) => programs.start(dir, options));
		assert.equal(output, `${dir}\nhi there\n`);
		assert.equal(code, 0);
	});

	it("takes what it left running in its process group with it when it exits", async () => {
		const lines: string[] = [];
		const program = await shell("sleep 1000 & echo $!", lines);
		assert.equal(await program.exited, 0);
		const left = Number(lines[0]);
		await eventually(
			() => running(left),
			(alive) => !alive,
		);
	});

	it("is killed with its group by close, and its end rejects", async () => {
		const lines: string[] = [];
		const program = await shell("sleep 1000 & echo $!; wait", lines);
		await eventually(
			() => lines.length,
			(count) => count > 0,
		);
		program.close();
		await assert.rejects(program.exited, /closed/);
		const child = Number(lines[0]);
		await eventually(
			() => running(child),
			(alive) => !alive,
		);
	});

	it("fails to start when the program or the folder is missing", async () => {
		await assert.rejects(programs.start(dir, { argv: ["p4-no-such-program"], onStdout: () => {} }), /ENOENT/);
		await assert.rejects(programs.start(join(dir, "gone"), { argv: ["true"], onStdout: () => {} }), /ENOENT/);
	});

	it("goes when the programs close, and none starts after", async () => {
		const program = await shell("sleep 1000");
		programs.close();
		await assert.rejects(program.exited, /lost/);
		await assert.rejects(shell("true"), /closed/);
	});

	it("answers 128 + the signal's number for a program a signal ended", async () => {
		const program = await shell("kill -TERM $$");
		assert.equal(await program.exited, 143);
	});

	it("never signals its group once it exited, however often it is closed", async () => {
		const program = await shell("true");
		assert.equal(await program.exited, 0);
		const kill = process.kill;
		const signalled: number[] = [];
		process.kill = ((pid: number, signal?: string | number) => {
			signalled.push(pid);
			return kill(pid, signal);
		}) as typeof process.kill;
		try {
			program.close();
			program.close();
		} finally {
			process.kill = kill;
		}
		assert.deepEqual(signalled, []);
	});

	it("tells its end although a descendant of another group keeps its output open", async () => {
		const lines: string[] = [];
		const spawnOne = `const c = require("node:child_process").spawn("sleep", ["1000"], { detached: true, stdio: ["ignore", "inherit", "inherit"] }); console.log(c.pid); c.unref();`;
		const program = await programs.start(dir, {
			argv: [process.execPath, "-e", spawnOne],
			onStdout: (bytes) => lines.push(...new TextDecoder().decode(bytes).split("\n").filter(Boolean)),
		});
		try {
			assert.equal(await program.exited, 0);
		} finally {
			const descendant = Number(lines[0]);
			if (descendant > 0) process.kill(descendant, "SIGKILL");
		}
	});
});

describe("a worker killed hard", { skip: process.platform === "win32" }, () => {
	it("takes its program along, one that ignores its input's end and SIGTERM, and the child it started", async () => {
		const host = spawn(
			process.execPath,
			[
				"--conditions=source",
				"--disable-warning=ExperimentalWarning",
				fileURLToPath(new URL("./programs-host.ts", import.meta.url)),
				"sh",
				"-c",
				"trap '' TERM HUP; sleep 1000 & echo $$ $!; while :; do sleep 1; done",
			],
			{ cwd: dir, stdio: ["ignore", "pipe", "inherit"] },
		);
		let started: number[] = [];
		try {
			for await (const line of createInterface({ input: host.stdout })) {
				started = line.split(" ").map(Number);
				break;
			}
			assert.equal(started.length, 2, "the program and its child");
			const ended = new Promise((resolve) => host.once("exit", resolve));
			host.kill("SIGKILL");
			await ended;
			await eventually(
				() => started.filter(running),
				(left) => left.length === 0,
			);
		} finally {
			host.kill("SIGKILL");
			for (const pid of started.filter(running)) process.kill(pid, "SIGKILL");
		}
	});
});

describe("a program on Node on Windows", { skip: process.platform !== "win32" }, () => {
	it("is refused: Windows needs pi-env's daemon to end what a program starts", async () => {
		const programs = new NodeProcesses();
		try {
			await assert.rejects(
				programs.start(dir, { argv: ["cmd.exe", "/c", "exit"], onStdout: () => {} }),
				/needs pi-env's daemon on Windows/,
				"a start on Windows is refused",
			);
		} finally {
			programs.close();
		}
	});
});
