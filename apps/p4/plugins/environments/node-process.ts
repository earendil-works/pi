// A program on This device started by Node itself (`MachineProcess`), for the mode without a pi-env daemon
// (`local-mode.ts`), with the daemon's `process` semantics: the program and its arguments run directly without a shell,
// in its own process group (a job object's stand-in on Windows: `taskkill /T`), killed with that group when it exits
// (a wrapper such as `npx` that exits leaves nothing running) or is closed; `exited` its exit code once its output was
// read to the end, rejecting when it ended by a signal it was not closed with, and after `close()`. The programs a
// mode's environments started are kept (`NodeProcesses`), so its close kills those still running, as a daemon's lost
// connection does.

import { type ChildProcess, spawn } from "node:child_process";
import { join } from "node:path";
import type { MachineProcess, MachineProcessOptions } from "./contract.worker.ts";

/** Whether programs get a process group of their own (POSIX): Windows kills a tree with `taskkill /T` instead. */
const GROUPS = process.platform !== "win32";

/** The programs one mode's environments started on Node, killed at its close. */
export class NodeProcesses {
	readonly #running = new Set<ChildProcess>();
	#closed = false;

	/**
	 * Starts `options.argv` in folder `cwd`: resolves once it runs, rejects when it can't start (the folder or the program
	 * missing) or after `close()`.
	 */
	async start(cwd: string, options: MachineProcessOptions): Promise<MachineProcess> {
		if (this.#closed) throw new Error("environments: This device's programs were closed");
		const [program, ...args] = options.argv;
		if (program === undefined) throw new Error("environments: no program to start (empty argv)");
		const child = spawn(program, args, {
			cwd,
			env: { ...process.env, ...options.env },
			stdio: ["pipe", "pipe", "pipe"],
			detached: GROUPS,
			windowsHide: true,
		});
		// Writes after the program ended fail on the pipe: dropped, as the type says.
		child.stdin.on("error", () => {});
		child.stdout.on("data", (bytes: Buffer) => options.onStdout(bytes));
		child.stderr.on("data", (bytes: Buffer) => options.onStderr?.(bytes));
		await new Promise<void>((resolve, reject) => {
			child.once("spawn", resolve);
			// Before it runs: the start fails; after: its end comes through `close` (a failed kill changes nothing).
			child.on("error", reject);
		});
		if (this.#closed) {
			killGroup(child);
			throw new Error("environments: This device's programs were closed");
		}
		this.#running.add(child);
		let closed = false;
		// Its group goes when it exits; its end is told once its output was read to the end (`close`, after the group
		// that may hold its pipes went).
		child.once("exit", () => {
			this.#running.delete(child);
			killGroup(child);
		});
		const exited = new Promise<number>((resolve, reject) => {
			child.once("close", (code, signal) => {
				if (closed) reject(new Error("environments: the program was closed"));
				else if (code !== null) resolve(code);
				else reject(new Error(`environments: the program ended by ${signal}`));
			});
		});
		// An end nobody waits for (a program killed with its programs' close) is no unhandled rejection, as pi-env's.
		exited.catch(() => {});
		return {
			write: (data) => {
				if (child.stdin.writable) child.stdin.write(data);
			},
			closeStdin: () => child.stdin.end(),
			close: () => {
				closed = true;
				killGroup(child);
			},
			exited,
		};
	}

	/** Kills every program still running and refuses new ones. */
	close(): void {
		this.#closed = true;
		for (const child of this.#running) killGroup(child);
	}
}

/** Kills `child` and its process group (on Windows its process tree); nothing for one already gone. */
function killGroup(child: ChildProcess): void {
	const pid = child.pid;
	if (pid === undefined) return;
	if (!GROUPS) {
		const taskkill = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe");
		const killing = spawn(taskkill, ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
		// A tree already gone makes taskkill fail: nothing left to kill.
		killing.on("error", () => {});
		return;
	}
	try {
		process.kill(-pid, "SIGKILL");
	} catch {
		// The group is gone already.
	}
}
