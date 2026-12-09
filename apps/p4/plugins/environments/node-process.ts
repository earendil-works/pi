// A program on This device started by Node itself (`MachineProcess`), for the mode without a pi-env daemon
// (`local-mode.ts`), with the daemon's `process` semantics: the program and its arguments run directly without a shell,
// in its own process group, killed with that group when it exits (a wrapper such as `npx` that exits leaves nothing
// running) or is closed; `exited` its exit code once its output was read to the end (128 + the signal's number for one
// a signal ended, as pi-env and Durable answer), rejecting after `close()` and when its programs' close lost it. A
// descendant of a group of its own that keeps the program's output open holds nothing up: the output is read for a
// moment after the exit, then let go; a close lets it go at once. Its group is signalled until its exit at most, never
// after (its id may be another group's by then). The programs a mode's environments started are kept
// (`NodeProcesses`), so its close kills those still running, as a daemon's lost connection does. Windows has no
// process groups and `taskkill /T` can't find a tree whose root exited: a program there needs pi-env's daemon (its job
// object).

import { type ChildProcess, type ChildProcessByStdio, spawn } from "node:child_process";
import { constants } from "node:os";
import type { Readable, Writable } from "node:stream";
import type { MachineProcess, MachineProcessOptions } from "./contract.worker.ts";

/** How long the output is read after the program exited, from its last bytes. */
const DRAIN_MS = 100;

/** Why a program ended before its own end was told: closed, or lost with its programs' close. */
type Ending = "closed" | "lost";

/** The programs one mode's environments started on Node, killed at its close. */
export class NodeProcesses {
	/** Each running program's end (`lost`), by its process. */
	readonly #running = new Map<ChildProcess, (why: Ending) => void>();
	#closed = false;

	/**
	 * Starts `options.argv` in folder `cwd`: resolves once it runs, rejects when it can't start (the folder or the program
	 * missing), on Windows, and after `close()`.
	 */
	async start(cwd: string, options: MachineProcessOptions): Promise<MachineProcess> {
		if (process.platform === "win32") {
			throw new Error("environments: a program on This device needs pi-env's daemon on Windows");
		}
		if (this.#closed) throw new Error("environments: This device's programs were closed");
		const [program, ...args] = options.argv;
		if (program === undefined) throw new Error("environments: no program to start (empty argv)");
		const child = spawn(program, args, {
			cwd,
			env: { ...process.env, ...options.env },
			stdio: ["pipe", "pipe", "pipe"],
			detached: true,
			windowsHide: true,
		});
		// Writes after the program ended fail on the pipe: dropped, as the type says.
		child.stdin.on("error", () => {});
		await new Promise<void>((resolve, reject) => {
			child.once("spawn", resolve);
			// Before it runs: the start fails; after: its end comes through `close` (a failed kill changes nothing).
			child.on("error", reject);
		});
		if (this.#closed) {
			killGroup(child.pid);
			throw new Error("environments: This device's programs were closed");
		}
		return this.#track(child, options);
	}

	/** Kills every program still running (their ends reject: lost) and refuses new ones. */
	close(): void {
		this.#closed = true;
		for (const end of this.#running.values()) end("lost");
	}

	/** Program `child` as a `MachineProcess`: its output, its group's kill until its exit, its end told once. */
	#track(child: ChildProcessByStdio<Writable, Readable, Readable>, options: MachineProcessOptions): MachineProcess {
		const { stdout, stderr } = child;
		/** Its process group while it may still be signalled: none once it exited or was killed. */
		let group = child.pid;
		let ending: Ending | undefined;
		let exited = false;
		let drain: ReturnType<typeof setTimeout> | undefined;
		const letGo = () => {
			clearTimeout(drain);
			stdout.destroy();
			stderr.destroy();
		};
		const draining = () => {
			clearTimeout(drain);
			drain = setTimeout(letGo, DRAIN_MS);
		};
		const end = (why: Ending) => {
			ending ??= why;
			killGroup(group);
			group = undefined;
			this.#running.delete(child);
			child.stdin.destroy();
			letGo();
		};
		stdout.on("data", (bytes: Buffer) => {
			options.onStdout(bytes);
			if (exited) draining();
		});
		stderr.on("data", (bytes: Buffer) => {
			options.onStderr?.(bytes);
			if (exited) draining();
		});
		this.#running.set(child, end);
		child.once("exit", () => {
			exited = true;
			this.#running.delete(child);
			// What it left in its group goes with it; the group is never signalled again.
			killGroup(group);
			group = undefined;
			draining();
		});
		const ended = new Promise<number>((resolve, reject) => {
			child.once("close", (code, signal) => {
				clearTimeout(drain);
				if (ending === "closed") reject(new Error("environments: the program was closed"));
				else if (ending === "lost")
					reject(new Error("environments: the program was lost with its machine's programs"));
				else resolve(code ?? 128 + (signal === null ? 0 : constants.signals[signal]));
			});
		});
		// An end nobody waits for (a program killed with its programs' close) is no unhandled rejection, as pi-env's.
		ended.catch(() => {});
		return {
			write: (data: Uint8Array | string) => {
				if (child.stdin.writable) child.stdin.write(data);
			},
			closeStdin: () => child.stdin.end(),
			close: () => end("closed"),
			exited: ended,
		};
	}
}

/** Kills process group `group` (none: nothing to kill); one gone already is no error. */
function killGroup(group: number | undefined): void {
	if (group === undefined) return;
	try {
		process.kill(-group, "SIGKILL");
	} catch {
		// The group is gone already.
	}
}
