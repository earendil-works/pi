// The compare's child processes (`bench/compare/process.ts`): a command's exit code and the tail of both outputs,
// appended to a log file when one is named, its whole standard output only through `outputOf`; a run returns only
// once its whole process group is gone: a member the leader left behind gets SIGKILL when the leader exits, a time
// limit stops the group, and a member that ignores SIGTERM gets SIGKILL after the grace time; a cleanup registered with
// `onEnd` runs once when its function is called. What a signal to the compare does is pinned end to end
// (`compare.test.ts`).

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { eventually } from "../../test/until.ts";
import { onEnd, outputOf, runProcess } from "../compare/process.ts";

/** Whether a process `pid` still runs. */
function running(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

describe("a command", () => {
	it("answers its exit code, its output and the tail of both, into a log file too", async () => {
		const dir = await mkdtemp(join(tmpdir(), "p4-bench-process-"));
		try {
			const log = join(dir, "log");
			const { finished, stdout } = await outputOf(
				process.execPath,
				["-e", "process.stdout.write('out'); process.stderr.write('err'); process.exitCode = 3"],
				{ cwd: dir, logFile: log },
			);
			if (finished.kind !== "exited") assert.fail(`timed out: ${finished.tail}`);
			assert.equal(finished.code, 3);
			assert.equal(stdout, "out");
			assert.ok(finished.tail.includes("out") && finished.tail.includes("err"));
			await eventually(
				() => readFile(log, "utf8"),
				(text) => text.includes("out") && text.includes("err"),
			);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("keeps only the tail of a long output", async () => {
		const finished = await runProcess(process.execPath, ["-e", "process.stdout.write('x'.repeat(10000) + 'end')"], {
			cwd: tmpdir(),
		});
		if (finished.kind !== "exited") assert.fail(`timed out: ${finished.tail}`);
		assert.equal(finished.tail.length, 4000);
		assert.ok(finished.tail.endsWith("end"));
	});
});

/**
 * A leader starting a member of its own process group, with stdio of its own, that ignores SIGTERM, prints the
 * member's pid and then exits (`exits`) or waits.
 */
function leaving(exits: "exits" | "waits"): string {
	return [
		"const { spawn } = require('node:child_process');",
		"const member = spawn(process.execPath, ['-e', 'process.on(\\'SIGTERM\\', () => {}); setInterval(() => {}, 1000)'], { stdio: 'ignore' });",
		"console.log('member ' + member.pid);",
		exits === "exits" ? "process.exit(0);" : "setInterval(() => {}, 1000);",
	].join("\n");
}

describe("the process group", () => {
	it("is gone when a run returns: a member the leader left behind gets SIGKILL", async () => {
		const finished = await runProcess(process.execPath, ["-e", leaving("exits")], { cwd: tmpdir(), limitMs: 10_000 });
		assert.equal(finished.kind, "exited");
		const member = Number(/member (\d+)/.exec(finished.tail)?.[1]);
		assert.ok(member > 0);
		assert.equal(running(member), false);
	});

	it("is gone when a timed-out run returns, a member that ignores SIGTERM too", async () => {
		const finished = await runProcess(process.execPath, ["-e", leaving("waits")], { cwd: tmpdir(), limitMs: 1000 });
		assert.equal(finished.kind, "timed out");
		const member = Number(/member (\d+)/.exec(finished.tail)?.[1]);
		assert.ok(member > 0);
		assert.equal(running(member), false);
	});
});

describe("the time limit", () => {
	it("stops the whole group, a grandchild too", async () => {
		const script = [
			"const { spawn } = require('node:child_process');",
			"const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });",
			"console.log('grandchild ' + grandchild.pid);",
			"setInterval(() => {}, 1000);",
		].join("\n");
		const finished = await runProcess(process.execPath, ["-e", script], { cwd: tmpdir(), limitMs: 1000 });
		assert.equal(finished.kind, "timed out");
		const grandchild = Number(/grandchild (\d+)/.exec(finished.tail)?.[1]);
		assert.ok(grandchild > 0);
		await eventually(
			() => running(grandchild),
			(alive) => !alive,
		);
	});

	it("kills a group that ignores SIGTERM after the grace time", async () => {
		const script = "process.on('SIGTERM', () => {}); console.log('pid ' + process.pid); setInterval(() => {}, 1000);";
		const finished = await runProcess(process.execPath, ["-e", script], { cwd: tmpdir(), limitMs: 500 });
		assert.equal(finished.kind, "timed out");
		const pid = Number(/pid (\d+)/.exec(finished.tail)?.[1]);
		// It ignores SIGTERM: only the SIGKILL after the grace time ends it.
		await eventually(
			() => running(pid),
			(alive) => !alive,
		);
	});
});

describe("onEnd", () => {
	it("runs a cleanup once when its function is called", () => {
		let runs = 0;
		const cleanup = onEnd(() => runs++);
		cleanup();
		cleanup();
		assert.equal(runs, 1);
	});
});
