// Test programs: publishing and checking the pid of a command that should still be running, and a machine program's
// round trip (folder, stdin, stdout, environment and exit code).

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type { MachineProcess, MachineProcessOptions } from "@earendil-works/pi-roam/v1/worker/environments";
import { eventually } from "./until.ts";

/** Shell code to publish the shell's pid in `path`. A reader must never see the empty file between open and write. */
export function publishPid(path: string): string {
	const file = path.replaceAll("'", "'\\''");
	return `echo $$ > '${file}.tmp' && mv '${file}.tmp' '${file}'`;
}

/** Waits for the shell to publish its pid and checks it is running before the case asks it to stop. */
export async function startedPid(path: string): Promise<number> {
	const pid = Number(await eventually(() => readFile(path, "utf8")));
	assert.ok(alive(pid), `process ${pid} stopped before the test stopped it`);
	return pid;
}

/** Whether process `pid` lives. Signal 0 with pid 0 would find the test's own group, even after the program exited. */
export function alive(pid: number): boolean {
	assert.ok(Number.isInteger(pid) && pid > 0, `expected a positive integer pid, got ${pid}`);
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** What the program printed (its folder, then `hi there`) and its exit code. */
export type Talked = { readonly output: string; readonly code: number };

/** The program: its folder, then the line read and the variable `PI_ROAM_TEST_WORD`. */
const TALK = ["sh", "-c", 'pwd; read line; printf "%s %s\\n" "$line" "$PI_ROAM_TEST_WORD"'];

/** Runs the program through `start`, writes `hi` to it, closes its stdin and waits for its end. */
export async function talked(start: (options: MachineProcessOptions) => Promise<MachineProcess>): Promise<Talked> {
	const decoder = new TextDecoder();
	let output = "";
	const program = await start({
		argv: TALK,
		env: { PI_ROAM_TEST_WORD: "there" },
		onStdout: (bytes) => {
			output += decoder.decode(bytes, { stream: true });
		},
	});
	program.write("hi\n");
	program.closeStdin();
	const code = await program.exited;
	return { output: output + decoder.decode(), code };
}
