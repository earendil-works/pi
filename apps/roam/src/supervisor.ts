// The background server's supervisor: runs the server as its child, starts it again after a crash, ends when it stops.
// Run: supervisor.ts <dataDir> <stateDir> <node's arguments of the server's command...>.
// Detached, it leads a process group its server joins (session workers lead their own). One per data directory: it
// holds `supervisor.sock`, so `pi-roam stop` finds it also while no server runs between two starts.
//
// A start *served* once it told the supervisor it listens (its store open, its plugins loaded, its port bound). Exit 0 is
// a stop; `RESTART_EXIT` after serving asks to start again at once. Anything else after serving is a crash, and the
// next start waits 1 s, doubled for each crash in a row. A start that dies before it serves (`RESTART_EXIT` too: only a
// serving server asks for a restart):
// - when no start of this supervisor served yet, failed the start (a busy port, another server on the directory): the
//   supervisor ends with its exit code instead of trying again for ever;
// - after one served (a restart, a crash), starts the same command again after 1, 2, 4, 8 and 16 s (`TRIES`: a lock or
//   a port the old process still releases), then gives up and ends. The start that serves gets the failed ones
//   (`FAILED_STARTS`): `pi-roam status` and the agents' restart say them.
// It starts the one command line it was given: no older copy of the code exists to fall back to (a checkout's files are
// what is on disk now), so a restart first refuses a checkout that would not start (`start-check.ts`). Another build is
// never started by it but by a restart's helper, which it runs when asked (`hand-over`, `hand-over.ts`) and which stops
// it.
// A server tells it `{ kind: "listening", port }` once it listens (only that counts as served) or `{ kind:
// "start-failed", failure }` before it exits; the supervisor keeps a start's failure in the state folder
// (`start-result.ts`, `start.json`) before anything else (its socket released last), so `pi-roam start` reads why after
// it gave up, and removes it once a start listens.

import "./minimum-node.ts";
import { type ChildProcess, spawn } from "node:child_process";
import { writeSync } from "node:fs";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { epochNow } from "./api/v1/shared/ids.ts";
import { FAILED_STARTS, type FailedStart, openServerLog, RESTART_EXIT } from "./files.ts";
import { isHandOver, startHelper } from "./hand-over.ts";
import { type SupervisorAnswer, supervisorSocket, takeSocket } from "./local-socket.ts";
import { asStartFailure, forgetStartFailure, keepStartFailure, START_FILE, type StartFailure } from "./start-result.ts";

/** The wait before a crashed server starts again: 1 s, doubled for each crash in a row, at most 30 s. */
const FIRST_DELAY_MS = 1000;
const LONGEST_DELAY_MS = 30_000;

/** A server that ran this long was no crash in a row: the next wait is the first one again. */
const SETTLED_MS = 60_000;

/**
 * How often a start that died before it served is tried again once an earlier start served: 1, 2, 4, 8 and 16 s
 * apart, about 31 s in all (see the file's head).
 */
const TRIES = 5;

/**
 * Runs the server `command` on `dataDir` until it is stopped, starting it again after each crash; its log is in
 * `stateDir`. Both the wait after a crash and the retries of a failed start begin at `firstDelayMs`.
 */
export async function supervise(
	dataDir: string,
	stateDir: string,
	command: readonly string[],
	firstDelayMs: number,
): Promise<void> {
	let stopping = false;
	let child: ChildProcess | undefined;
	let wake: (() => void) | undefined;
	let log: Log | undefined;
	// Ready before the socket answers: a stop asked while the log opens is kept, and no server starts after it.
	const stop = (): void => {
		// Once: the server closes on its first `SIGTERM`, a second would end it halfway.
		if (stopping) return;
		stopping = true;
		child?.kill("SIGTERM");
		// After the answer: woken during its wait, the supervisor releases its socket at once, which would cut off the
		// stop's answer still being written.
		setImmediate(() => wake?.());
	};
	const taken = await takeSocket(
		supervisorSocket(dataDir),
		BACKGROUND_CONTEXT,
		async (request): Promise<SupervisorAnswer> => {
			// A trust boundary: a request on the socket: its kind, and a helper's shape (`isHandOver`).
			const kind =
				typeof request === "object" && request !== null ? (request as { kind?: unknown }).kind : undefined;
			if (kind === "status") return { kind: "supervising", pid: process.pid, server: child?.pid ?? null, command };
			if (kind === "hand-over") return handOver((request as { helper?: unknown }).helper, log);
			if (kind !== "stop") return { kind: "invalid" };
			stop();
			return { kind: "stopping" };
		},
	).catch(async (error: unknown) => {
		// Its stderr goes nowhere (`pi-roam` spawns it detached): the log, which `pi-roam` names, says why it did not
		// start.
		(await logOf(stateDir)).say(`could not take ${supervisorSocket(dataDir)}: ${String(error)}`);
		process.exit(1);
	});
	if (taken.kind === "held") process.exit(1);
	for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, stop);
	log = await logOf(stateDir);
	const { out, say } = log;
	const diagnostics = new StartDiagnostics(stateDir, say);
	const starts = new Starts(firstDelayMs);
	let code = 0;
	while (!stopping) {
		const started = Date.now();
		const env = starts.env();
		child = spawn(process.execPath, command, { stdio: ["ignore", out, out, "ipc"], env, windowsHide: true });
		say(`the server starts (pid ${child.pid})`);
		const ended = await runOnce(child, say, () => void diagnostics.forget());
		child = undefined;
		// A start that ended before it served: its failure kept, or none (it said nothing: the log says why).
		if (!ended.listened) await (ended.failure === undefined ? diagnostics.forget() : diagnostics.keep(ended.failure));
		// A stop's `SIGTERM` that came before the server could handle it (it closes and exits 0 on it) ended it: stopped.
		code = stopping && ended.signal === "SIGTERM" ? 0 : ended.code;
		if (stopping) break;
		const next = starts.next(ended, Date.now() - started);
		if (next.why !== undefined) say(next.why);
		if (next.kind === "end") break;
		if (next.kind === "restart") continue;
		await new Promise<void>((resolve) => {
			wake = resolve;
			setTimeout(resolve, next.wait);
		});
		// A stop during the wait: the server was stopped, not crashed.
		if (stopping) code = 0;
	}
	await taken.socket.release();
	process.exit(code);
}

/**
 * The supervisor's writes of `start.json`, one at a time in the order asked (a listening start's removal never lands
 * after the next start's failure). A write that fails is said in the log and supervision goes on: the file is a
 * diagnostic, never a reason to stop starting the server or to keep the socket.
 */
class StartDiagnostics {
	readonly #stateDir: string;
	readonly #say: (text: string) => void;
	#last: Promise<void> = Promise.resolve();

	constructor(stateDir: string, say: (text: string) => void) {
		this.#stateDir = stateDir;
		this.#say = say;
	}

	/** Forgets the kept failure (a start listened, or one failed saying nothing); resolves once done or said failed. */
	forget(): Promise<void> {
		return this.#then(() => forgetStartFailure(this.#stateDir));
	}

	/** Keeps `failure` as the last failed start; resolves once done or said failed. */
	keep(failure: StartFailure): Promise<void> {
		return this.#then(() => keepStartFailure(this.#stateDir, failure));
	}

	#then(write: () => Promise<void>): Promise<void> {
		this.#last = this.#last.then(write).catch((error: unknown) => {
			this.#say(`could not update ${START_FILE}: ${error instanceof Error ? error.message : String(error)}`);
		});
		return this.#last;
	}
}

/** How a start ended (`runOnce`): the failure it reported before it exited, if any. */
type Ended = {
	readonly code: number;
	readonly signal: NodeJS.Signals | null;
	readonly listened: boolean;
	readonly failure?: StartFailure;
};

/** What follows a start: start again at once (asked for), after a wait, or end; with what the log says. */
type Next =
	| { readonly kind: "restart"; readonly why: string }
	| { readonly kind: "again"; readonly wait: number; readonly why: string }
	| { readonly kind: "end"; readonly why?: string };

/**
 * What the supervisor keeps across its starts (see the file's head): the wait after a crash, whether a start served,
 * and the starts that died before serving since the last one that did.
 */
class Starts {
	readonly #firstDelayMs: number;
	#delay: number;
	#served = false;
	#failed: FailedStart[] = [];

	constructor(firstDelayMs: number) {
		this.#firstDelayMs = firstDelayMs;
		this.#delay = firstDelayMs;
	}

	/** The next start's environment: the failed starts since the last that served (`FAILED_STARTS`), when any. */
	env(): NodeJS.ProcessEnv {
		return this.#failed.length === 0
			? process.env
			: { ...process.env, [FAILED_STARTS]: JSON.stringify(this.#failed) };
	}

	/** What follows a start that was not stopped and ended as `ended` after running `ran` ms. */
	next(ended: Ended, ran: number): Next {
		if (ended.listened) {
			this.#served = true;
			this.#failed = [];
		}
		// Asked for (`ServerRuntime.restart`): started again at once, as no crash. Only a server that serves asks; the
		// same exit before it served is a start that died, bounded as any other.
		if (ended.code === RESTART_EXIT && ended.listened) {
			this.#delay = this.#firstDelayMs;
			return { kind: "restart", why: "the server restarts" };
		}
		if (ended.code === 0 || (!ended.listened && !this.#served)) return { kind: "end" };
		if (ended.listened) {
			if (ran >= SETTLED_MS) this.#delay = this.#firstDelayMs;
			const wait = this.#delay;
			this.#delay = Math.min(wait * 2, LONGEST_DELAY_MS);
			return { kind: "again", wait, why: `the server exited with ${ended.code}; starting it again in ${wait} ms` };
		}
		const exit = ended.signal === null ? `exit ${ended.code}` : `signal ${ended.signal}`;
		this.#failed.push({ at: epochNow(), exit });
		const tries = this.#failed.length;
		if (tries > TRIES)
			return { kind: "end", why: `the server died before it served ${tries} times in a row; giving up` };
		// Its own doubling, apart from a crash's `#delay`: the waits after crashes in a row don't carry into the tries.
		const wait = this.#firstDelayMs * 2 ** (tries - 1);
		return {
			kind: "again",
			wait,
			why: `the server died before it served (${exit}); starting it again in ${wait} ms (${tries} of ${TRIES})`,
		};
	}
}

/**
 * Starts the restart's helper `helper`, printing to `log`. `invalid`, so the command starts it itself: no helper's
 * shape, the log not open yet, or a helper that didn't start (said in the log).
 */
async function handOver(helper: unknown, log: Log | undefined): Promise<SupervisorAnswer> {
	if (log === undefined || !isHandOver(helper)) return { kind: "invalid" };
	try {
		const pid = await startHelper(helper, log.out);
		log.say(`a restart is asked: its helper runs (pid ${pid})`);
		return { kind: "handed-over", pid };
	} catch (error) {
		log.say(`a restart's helper did not start: ${error instanceof Error ? error.message : String(error)}`);
		return { kind: "invalid" };
	}
}

/** The server's log: `out`, where the server prints itself, and `say`, what the supervisor adds, with its time. */
type Log = { readonly out: number; say(text: string): void };

/** Opens the server's log in `stateDir`. */
async function logOf(stateDir: string): Promise<Log> {
	const out = await openServerLog(stateDir);
	return { out, say: (text) => void writeSync(out, `${new Date().toISOString()} supervisor: ${text}\n`) };
}

/**
 * Waits for `child` to exit: its exit code (1 for a signal or a failed spawn), the signal that ended it, whether it had
 * listened (`listened` is called then) and the failure it reported.
 */
async function runOnce(child: ChildProcess, say: (text: string) => void, listened: () => void): Promise<Ended> {
	let served = false;
	let failure: StartFailure | undefined;
	child.on("message", (message: unknown) => {
		// A trust boundary: the server's IPC message, checked for its shape.
		const {
			kind,
			port,
			failure: reported,
		} = (typeof message === "object" && message !== null ? message : {}) as {
			readonly kind?: unknown;
			readonly port?: unknown;
			readonly failure?: unknown;
		};
		// Served only with the port it listens on: a message of another shape is no listening.
		if (kind === "listening" && Number.isInteger(port) && (port as number) > 0 && !served) {
			served = true;
			listened();
		} else if (kind === "start-failed") failure = asStartFailure(reported);
	});
	const { code, signal } = await new Promise<{ code: number; signal: NodeJS.Signals | null }>((resolve) => {
		child.once("error", (error) => {
			say(`the server did not start: ${error.message}`);
			resolve({ code: 1, signal: null });
		});
		child.once("exit", (exit, signal) => resolve({ code: exit ?? 1, signal }));
	});
	return { code, signal, listened: served, ...(failure === undefined ? {} : { failure }) };
}

// Last: `Starts` (a class, never hoisted) exists by now.
if (import.meta.main) {
	const [dataDir, stateDir, ...command] = process.argv.slice(2);
	if (dataDir !== undefined && stateDir !== undefined && command.length > 0)
		await supervise(dataDir, stateDir, command, FIRST_DELAY_MS);
}
