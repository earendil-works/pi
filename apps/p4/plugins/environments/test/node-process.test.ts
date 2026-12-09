// This device's programs on Node (`node-process.ts`), the mode without a daemon: a program runs directly in its folder
// with its variables, piped both ways, its exit code once its output was read; when it exits, what it left running in
// its process group goes with it (a wrapper such as `npx`); `close` kills it and its group and rejects `exited`; a
// program or folder that is missing fails the start; closing the programs kills those running and refuses new ones.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { eventually } from "../../../test/until.ts";
import { NodeProcesses } from "../node-process.ts";
import { talked } from "./program.ts";

let dir: string;
let programs: NodeProcesses;

beforeEach(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "p4-node-process-")));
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
		await assert.rejects(program.exited, /SIGKILL/);
		await assert.rejects(shell("true"), /closed/);
	});
});
