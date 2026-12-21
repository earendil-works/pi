// The compare's child processes (ERNDL-1288): a command run to its end in a process group of its own (a bench with
// the servers it launches), its time bounded, only the tail of its output kept (all of it only for a command whose
// output is used, git's). A run ends when its whole group has: members left behind by a leader that exited get
// SIGKILL, and a timed-out group gets SIGTERM, then SIGKILL after a grace time; a run returns only once no member of
// the group is left. Work a member moved into a process group of its own is not reached. A signal to the compare
// (SIGINT, SIGTERM, SIGHUP) marks it stopping, ends every running group and exits; however the compare ends, its exit
// kills the groups left and runs the registered cleanups (per-run directories). Those are what remove a run's
// directory when the signal's exit comes before the run's own `finally`: a process outside the group that still holds
// the run's output keeps the run waiting for its streams after the group is gone.

import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

/** How a command ended: it exited (its code and the tail of both outputs), or ran out of time. */
export type Finished =
	| { readonly kind: "exited"; readonly code: number | null; readonly tail: string }
	| { readonly kind: "timed out"; readonly tail: string };

/** Where and how a command runs: its directory, environment, a file both outputs are appended to, a time limit. */
export type RunOptions = {
	readonly cwd: string;
	readonly env?: NodeJS.ProcessEnv;
	readonly logFile?: string;
	readonly limitMs?: number;
};

/** Runs `command` with `args` in a process group of its own until the whole group ended; keeps its output's tail. */
export async function runProcess(command: string, args: readonly string[], options: RunOptions): Promise<Finished> {
	return (await run(command, args, options, { kind: "tail" })).finished;
}

/** Runs `command` as `runProcess` does and also answers all of its standard output (a command whose output is used). */
export function outputOf(
	command: string,
	args: readonly string[],
	options: RunOptions,
): Promise<{ readonly finished: Finished; readonly stdout: string }> {
	return run(command, args, options, { kind: "stdout" });
}

/** Registers `cleanup` (synchronous) to run when the compare ends; the function returned runs it now, once. */
export function onEnd(cleanup: () => void): () => void {
	cleanups.add(cleanup);
	return () => {
		if (cleanups.delete(cleanup)) cleanup();
	};
}

/** Whether a signal came that stops the compare. */
let stopped = false;

/** Whether the compare is stopping (a signal came): it starts no more runs. */
export function stopping(): boolean {
	return stopped;
}

/** What a run keeps of the standard output: its tail only, or all of it. */
type Capture = { readonly kind: "tail" } | { readonly kind: "stdout" };

/** How much of a command's output `Finished.tail` keeps. */
const TAIL_CHARS = 4000;

/** The groups running now, by their leader's pid. */
const running = new Set<number>();

/** What `within` answers when the time ran out first. */
const TIMED_OUT = Symbol("timed out");

/** How long a group's streams may stay open once no member of it is left (a process outside the group holding them). */
const STREAMS_MS = 1000;

/** `runProcess` and `outputOf`: the command run to the end of its group, with what `capture` keeps. */
async function run(
	command: string,
	args: readonly string[],
	options: RunOptions,
	capture: Capture,
): Promise<{ readonly finished: Finished; readonly stdout: string }> {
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
		if (capture.kind === "stdout") stdout += text;
		keep(text);
	});
	child.stderr.setEncoding("utf8").on("data", keep);
	const streamsClosed = new Promise<void>((resolve) => child.once("close", () => resolve()));
	const exited = new Promise<number | null>((resolve, reject) => {
		child.once("error", reject);
		child.once("exit", (code) => resolve(code));
	});
	const pid = child.pid!;
	running.add(pid);
	try {
		const ended = options.limitMs === undefined ? await exited : await within(exited, options.limitMs);
		if (ended === TIMED_OUT) {
			await stopGroup(pid);
			return { finished: { kind: "timed out", tail }, stdout };
		}
		await killGroup(pid);
		return { finished: { kind: "exited", code: ended, tail }, stdout };
	} finally {
		running.delete(pid);
		if ((await within(streamsClosed, STREAMS_MS)) === TIMED_OUT) {
			child.stdout.destroy();
			child.stderr.destroy();
		}
		log?.end();
	}
}

/** How long a stopped group has to end after SIGTERM before it gets SIGKILL. */
const STOP_GRACE_MS = 5000;

/** Ends the group led by `pid`: SIGTERM, then what is left of it gets SIGKILL after the grace time. */
async function stopGroup(pid: number): Promise<void> {
	signalGroup(pid, "SIGTERM");
	if (!(await goneWithin(pid, STOP_GRACE_MS))) await killGroup(pid);
}

/** How long a group may take to go once it got SIGKILL. */
const KILL_MS = 5000;

/** Sends SIGKILL to what is left of the group led by `pid` and waits until no member is left; throws if one stays. */
async function killGroup(pid: number): Promise<void> {
	if (!groupAlive(pid)) return;
	signalGroup(pid, "SIGKILL");
	if (!(await goneWithin(pid, KILL_MS))) {
		throw new Error(`bench: process group ${pid} still has members ${KILL_MS / 1000} s after SIGKILL`);
	}
}

/** How often `goneWithin` looks at the group. */
const GROUP_POLL_MS = 20;

/**
 * Whether the group led by `pid` has no member left within `ms` (the kernel has no signal for that: polled, and the
 * polling ends with the answer, so nothing keeps looking after a deadline).
 */
async function goneWithin(pid: number, ms: number): Promise<boolean> {
	const deadline = performance.now() + ms;
	while (groupAlive(pid)) {
		if (performance.now() >= deadline) return false;
		await sleep(GROUP_POLL_MS);
	}
	return true;
}

/** Whether a member of the group led by `pid` is left. */
function groupAlive(pid: number): boolean {
	try {
		process.kill(-pid, 0);
		return true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
		throw error;
	}
}

/** Sends `signal` to the group led by `pid`; a group already gone is no error. */
function signalGroup(pid: number, signal: NodeJS.Signals): void {
	try {
		process.kill(-pid, signal);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
	}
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

/** The cleanups to run when the compare ends, however it ends. */
const cleanups = new Set<() => void>();

// `exit` listeners run synchronously: what is left of the groups gets SIGKILL and the cleanups run, nothing is awaited.
process.once("exit", () => {
	for (const pid of running) signalGroup(pid, "SIGKILL");
	for (const cleanup of cleanups) cleanup();
	cleanups.clear();
});
for (const [signal, number] of [
	["SIGINT", 2],
	["SIGTERM", 15],
	["SIGHUP", 1],
] as const) {
	process.once(signal, () => {
		stopped = true;
		// The exit runs the cleanups.
		void Promise.all([...running].map((pid) => stopGroup(pid))).then(() => process.exit(128 + number));
	});
}
