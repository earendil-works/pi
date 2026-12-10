// A program on This device started by Node itself (`MachineProcess`), for the mode without a pi-env daemon
// (`local-mode.ts`), with the daemon's `process` semantics: the program and its arguments run directly without a shell,
// in its own process group, killed with that group when it exits (a wrapper such as `npx` that exits leaves nothing
// running) or is closed; `exited` its exit code once its output was read to the end (128 + the signal's number for one
// a signal ended, as pi-env and Durable answer), rejecting after `close()` and when its programs' close lost it. A
// descendant of a group of its own that keeps the program's output open holds nothing up: the output is read for a
// moment after the exit, then let go; a close lets it go at once. Its group is signalled until its exit at most, never
// after (its id may be another group's by then). The programs a mode's environments started are kept
// (`NodeProcesses`), so its close kills those still running, as a daemon's lost connection does. A worker that dies
// without its close (SIGKILL, a crash, out of memory) runs no code of its own, so a watchdog does it (`Watchdog`): a
// shell in a process group of its own, started before the first program, told each program's group as it starts and
// as it ends over a pipe from the worker; when that pipe closes (the worker gone, however it ended: the system closes
// its end) it kills every group still running and ends. A program that ignores its input's end, and what it started
// in its group, go too; only what left the group is not reached (as with a close). Windows has no process groups and
// `taskkill /T` can't find a tree whose root exited: a program there needs pi-env's daemon (its job object).

import { type ChildProcess, type ChildProcessByStdio, spawn } from "node:child_process";
import type { Socket } from "node:net";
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
	/** Kills the programs' groups once this process is gone without its close. */
	readonly #watchdog = new Watchdog();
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
		// No program runs unwatched: one whose watchdog can't start doesn't start either.
		await this.#watchdog.started();
		if (this.#closed) throw new Error("environments: This device's programs were closed");
		const child = spawn(program, args, {
			cwd,
			env: { ...process.env, ...options.env },
			stdio: ["pipe", "pipe", "pipe"],
			detached: true,
			windowsHide: true,
		});
		// Told at once, before the program runs any code of its own: a worker dying from here on takes it along.
		if (child.pid !== undefined) this.#watchdog.watch(child.pid);
		// Writes after the program ended fail on the pipe: dropped, as the type says.
		child.stdin.on("error", () => {});
		await new Promise<void>((resolve, reject) => {
			child.once("spawn", resolve);
			// Before it runs: the start fails; after: its end comes through `close` (a failed kill changes nothing).
			child.on("error", reject);
		});
		if (this.#closed) {
			killGroup(child.pid);
			if (child.pid !== undefined) this.#watchdog.release(child.pid);
			throw new Error("environments: This device's programs were closed");
		}
		return this.#track(child, options);
	}

	/** Kills every program still running (their ends reject: lost), refuses new ones, and lets the watchdog end. */
	close(): void {
		this.#closed = true;
		for (const end of this.#running.values()) end("lost");
		this.#watchdog.close();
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
		// Kills the group a last time; from then on nobody signals it (the watchdog neither).
		const killLast = () => {
			killGroup(group);
			if (group !== undefined) this.#watchdog.release(group);
			group = undefined;
		};
		const end = (why: Ending) => {
			ending ??= why;
			killLast();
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
			killLast();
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

/**
 * The watchdog of one mode's programs (see the file's head): a shell in a process group of its own, reading `+<group>`
 * (a program started) and `-<group>` (its group killed a last time) lines on its input; at the input's end it kills
 * every group still listed, then ends. Interrupts, hangups and terminations don't end it (the worker's terminal or
 * supervisor signalling it first would leave the programs): only its input's end does. Started at the first program,
 * started again (told every group still running) when it ended before the close; it never keeps this process alive.
 */
class Watchdog {
	#child: ChildProcessByStdio<Writable, null, null> | undefined;
	/** Settles once the shell runs; rejects when it can't start. */
	#started: Promise<void> | undefined;
	readonly #groups = new Set<number>();
	#closed = false;

	/** Starts the shell unless it runs; resolves once it does, rejects when it can't start. */
	started(): Promise<void> {
		if (this.#started !== undefined) return this.#started;
		const child = spawn("sh", ["-c", WATCHDOG], {
			stdio: ["pipe", "ignore", "ignore"],
			detached: true,
			windowsHide: true,
		});
		this.#child = child;
		// A write once it ended fails on the pipe: its exit starts the next one.
		child.stdin.on("error", () => {});
		// Node makes a "pipe" stdio a `net.Socket`, which `unref` lets the worker end beside it.
		(child.stdin as Socket).unref();
		child.unref();
		const started = new Promise<void>((resolve, reject) => {
			child.once("spawn", resolve);
			child.once("error", reject);
		});
		this.#started = started;
		child.once("exit", () => {
			if (this.#child !== child) return;
			this.#child = undefined;
			this.#started = undefined;
			if (this.#closed || this.#groups.size === 0) return;
			// Killed from outside while programs run: a new one takes them all over (`started` tells it each group).
			this.started().catch(() => {});
		});
		started.catch(() => {
			if (this.#child === child) {
				this.#child = undefined;
				this.#started = undefined;
			}
		});
		for (const group of this.#groups) this.#send(`+${group}`);
		return started;
	}

	/** Watches process group `group`, a program's just started. */
	watch(group: number): void {
		this.#groups.add(group);
		this.#send(`+${group}`);
	}

	/** Stops watching `group`, killed a last time: its id may be another's later. */
	release(group: number): void {
		if (this.#groups.delete(group)) this.#send(`-${group}`);
	}

	/** Ends the shell (its input closed with nothing listed); none starts after it. */
	close(): void {
		this.#closed = true;
		this.#child?.stdin.end();
	}

	#send(line: string): void {
		this.#child?.stdin.write(`${line}\n`);
	}
}

/**
 * The watchdog's script (POSIX `sh`: bash and dash alike): the listed groups in one space-separated string, each line
 * adding or taking one, the kill of each left at the input's end.
 */
const WATCHDOG = `trap '' INT HUP TERM
groups=' '
while IFS= read -r line; do
	case $line in
		+*) groups="$groups\${line#+} " ;;
		-*)
			id=\${line#-}
			case $groups in *" $id "*) groups="\${groups%%" $id "*} \${groups#*" $id "}" ;; esac
			;;
	esac
done
for id in $groups; do kill -9 "-$id" 2>/dev/null; done`;

/** Kills process group `group` (none: nothing to kill); one gone already is no error. */
function killGroup(group: number | undefined): void {
	if (group === undefined) return;
	try {
		process.kill(-group, "SIGKILL");
	} catch {
		// The group is gone already.
	}
}
