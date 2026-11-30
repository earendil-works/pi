// The compare's child processes (ERNDL-1288): a command run to its end with its output collected and its time
// bounded, each in a process group of its own (a bench with the servers it launches and their workers), and stopped
// with the compare. A signal to the compare (SIGINT, SIGTERM, SIGHUP) stops every running group (SIGTERM, then SIGKILL
// after a grace time), runs the registered cleanups (per-run directories, the compare's lock) and exits; any other end
// of the compare signals the groups and runs the cleanups too.

import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

/** How a command ended: it exited (its code, its standard output, the tail of both outputs), or ran out of time. */
export type Finished =
	| { readonly kind: "exited"; readonly code: number | null; readonly stdout: string; readonly tail: string }
	| { readonly kind: "timed out"; readonly tail: string };

/** Where and how a command runs: its directory, environment, a file both outputs are appended to, a time limit. */
export type RunOptions = {
	readonly cwd: string;
	readonly env?: NodeJS.ProcessEnv;
	readonly logFile?: string;
	readonly limitMs?: number;
};

/** How much of a command's output `Finished.tail` keeps. */
const TAIL_CHARS = 4000;

/** The groups running now, by their leader's pid, each with what settles when it closed. */
const running = new Map<number, Promise<unknown>>();

/** What `within` answers when the time ran out first. */
const TIMED_OUT = Symbol("timed out");

/** Runs `command` with `args` in a process group of its own until it exits, or until `limitMs` passed (then stopped). */
export async function runProcess(command: string, args: readonly string[], options: RunOptions): Promise<Finished> {
	const child = spawn(command, args, {
		cwd: options.cwd,
		env: options.env ?? process.env,
		stdio: ["ignore", "pipe", "pipe"],
		detached: true,
	});
	const log = options.logFile === undefined ? undefined : createWriteStream(options.logFile, { flags: "a" });
	let stdout = "";
	let tail = "";
	const keep = (text: string) => {
		log?.write(text);
		tail = (tail + text).slice(-TAIL_CHARS);
	};
	child.stdout.setEncoding("utf8").on("data", (text: string) => {
		stdout += text;
		keep(text);
	});
	child.stderr.setEncoding("utf8").on("data", keep);
	const closed = new Promise<number | null>((resolve, reject) => {
		child.once("error", reject);
		child.once("close", resolve);
	});
	const pid = child.pid!;
	running.set(
		pid,
		closed.catch(() => undefined),
	);
	try {
		const ended = options.limitMs === undefined ? await closed : await within(closed, options.limitMs);
		if (ended === TIMED_OUT) {
			await stopGroup(pid, closed);
			return { kind: "timed out", tail };
		}
		return { kind: "exited", code: ended, stdout, tail };
	} finally {
		running.delete(pid);
		log?.end();
	}
}

/** The cleanups to run when the compare ends, however it ends. */
const cleanups = new Set<() => void>();

/** Registers `cleanup` (synchronous) to run when the compare ends; the returned function runs it now and unregisters. */
export function onEnd(cleanup: () => void): () => void {
	cleanups.add(cleanup);
	return () => {
		if (cleanups.delete(cleanup)) cleanup();
	};
}

/** How long a stopped group has to exit after SIGTERM before it gets SIGKILL. */
const STOP_GRACE_MS = 5000;

/** Stops the group led by `pid`: SIGTERM, then SIGKILL if it has not closed within the grace time. */
async function stopGroup(pid: number, closed: Promise<unknown>): Promise<void> {
	signalGroup(pid, "SIGTERM");
	if ((await within(closed, STOP_GRACE_MS)) === TIMED_OUT) signalGroup(pid, "SIGKILL");
}

/**
 * What `promise` settles to, or `TIMED_OUT` once `ms` passed first. The timer is cleared when the promise settles: a
 * pending one would keep the compare's process alive for the rest of its time.
 */
async function within<T>(promise: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
	const timer = new AbortController();
	try {
		return await Promise.race([promise, sleep(ms, TIMED_OUT, { signal: timer.signal })]);
	} finally {
		timer.abort();
	}
}

/** Sends `signal` to the group led by `pid`; a group already gone is no error. */
function signalGroup(pid: number, signal: NodeJS.Signals): void {
	try {
		process.kill(-pid, signal);
	} catch {
		// ESRCH: the group exited meanwhile.
	}
}

/** Runs every registered cleanup, once. */
function runCleanups(): void {
	for (const cleanup of cleanups) cleanup();
	cleanups.clear();
}

// `exit` listeners run synchronously: the groups get SIGTERM and the cleanups run, nothing is awaited.
process.once("exit", () => {
	for (const pid of running.keys()) signalGroup(pid, "SIGTERM");
	runCleanups();
});
for (const [signal, number] of [
	["SIGINT", 2],
	["SIGTERM", 15],
	["SIGHUP", 1],
] as const) {
	process.once(signal, () => {
		void Promise.all([...running].map(([pid, closed]) => stopGroup(pid, closed))).then(() => {
			runCleanups();
			process.exit(128 + number);
		});
	});
}
