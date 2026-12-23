// The local runner: each session's worker as a process on this machine, one operation at a time per session (a start
// waits for the previous worker's exit).
//
// A crash fails the session, and so does a second lost link within a minute of the last recovery; a failed session
// recovers by itself after a backoff (1 s, doubling with each failure within the hour, up to 10 minutes), or at once
// on `retry` or a rollout: a person's input that crashes the worker never keeps the session from everyone, and one that
// crashes it on every start costs a fork per backoff. A running worker's lost link (either side's heartbeat, a
// protocol error) is no crash: the next start forks again, as Chord's workers do. A stop suspends the session until
// `retry`: a rollout, a stop, a backoff's recovery and `close` recover the route, never lift a stop (the base holds
// every restart against a start the route has not settled). A rollout also reaches a start that has not forked yet.
//
// A worker that says it is outdated (Pi's code on disk changed under the running server) fails its session as a crash
// does, and people are told to restart Pi (`WorkerRefusals`) until a retry or a rollout tries again.
//
// `close` refuses new starts, forks nothing for a start under way and stops every worker at once, not after what its
// session queued: a start queued behind a worker that does not answer would wait for its exit forever. It recovers
// every session it retires for the next runner. The runner counts as closing from its object's end (`endsWith`), which
// comes before its close: a server's close ends the workers' links and its objects in one step, then closes the
// objects' natives one by one, and a worker whose link the close ended may exit before the runner's turn; its exit is
// the close's, never a lost link.

import { readdir, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
	type Address,
	awaitWithContext,
	ChordError,
	type Context,
	invalid,
	type PluginName,
	reportError,
	Session,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import type {
	PluginScript,
	RolloutHost,
	StartedWorker,
	WorkerRunner,
	WorkerState,
} from "@earendil-works/pi-roam/v1/server";
import { type RunnerRuntime, WorkerProcess } from "./worker-process.ts";

/**
 * One session's operations, one at a time (`tail`, and how many are `pending`), its worker process, the start under
 * way that has not forked yet (`forking`: its worker, `undefined` when it forked none), its failure with the timer
 * that recovers it (`retrying`), how many failures came in a row (`failures`: their count and the last's time, on the
 * monotonic clock) and its last recovery (`recovered`: when, and the timer that clears it a minute later); kept only
 * while it has a worker, an operation, a failure or a recovery.
 */
type WorkerQueue = {
	readonly session: SessionId;
	tail: Promise<void>;
	pending: number;
	worker: WorkerProcess | undefined;
	forking: Promise<WorkerProcess | undefined> | undefined;
	failed: string | undefined;
	retrying: ReturnType<typeof setTimeout> | undefined;
	failures: { readonly count: number; readonly at: number } | undefined;
	recovered: { readonly at: number; readonly clear: ReturnType<typeof setTimeout> } | undefined;
};

/** A session's id as the things store makes it (a UUID; a test's short name): one path segment, never `.` or `..`. */
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

/** How long a worker may take to be ready before it is killed. */
export const START_MS = 60_000;

/** How long after a session recovered from a lost link another one fails it (Chord's workers: 1 minute). */
export const RECOVERY_MS = 60_000;

/** How long a session's first failure waits before it recovers; each failure in a row doubles it. */
export const RETRY_MS = 1_000;

/** The longest a failed session waits before it recovers. */
export const RETRY_MAX_MS = 10 * 60_000;

/** How long after a session's last failure the next one counts as the first again. */
export const FAILURES_MS = 60 * 60_000;

/**
 * The local runner over `runtime` (read at each use: a reload of the base never happens, a plugin's may); a worker
 * not ready within `START_MS` is killed.
 */
export class LocalRunner implements WorkerRunner {
	readonly #runtime: () => RunnerRuntime;
	readonly #queues = new Map<SessionId, WorkerQueue>();
	readonly #refused: (session: SessionId, refused: boolean) => void;
	/** Set once its object ended or `close` started: nothing forks after it, and a lost link is the close's. */
	#closing = false;

	/** `refused` is told a session whose worker is outdated, and when that may be over (a retry, a rollout, a start). */
	constructor(runtime: () => RunnerRuntime, refused: (session: SessionId, refused: boolean) => void = () => {}) {
		this.#runtime = runtime;
		this.#refused = refused;
	}

	start(address: Address<typeof Session>, context: Context): Promise<StartedWorker> {
		if (this.#closing) return Promise.reject(closed());
		const { session } = address.params;
		const queue = this.#queueOf(session);
		return this.#enqueue(queue, async () => {
			if (queue.worker !== undefined) await queue.worker.gone;
			if (queue.failed !== undefined) {
				throw new ChordError({
					code: "unavailable",
					message: `runner: session ${session}: worker ${queue.failed}`,
				});
			}
			const forking = this.#fork(queue, context);
			queue.forking = forking.catch(() => undefined);
			try {
				const worker = await forking;
				// The route refused its link (the session was stopped while it started): this worker's stop, no crash.
				return { link: worker.link, refused: () => void worker.stop() };
			} finally {
				queue.forking = undefined;
			}
		});
	}

	async stop(session: SessionId): Promise<void> {
		// A held session's route would start it again once its link drops: suspended until `retry` or its last release.
		this.#runtime().sessions.suspend(Session({ session }));
		const queue = this.#queues.get(session);
		if (queue === undefined) return;
		// Against the start the route has not settled, if any (the base holds it): should a `retry` (or the last holder's
		// release and a new hold) lift the suspension while that start runs, the worker the queued stop then kills leaves
		// the route's holders failed, and this resolves the session again; a suspension still in force keeps it stopped.
		this.#runtime().sessions.recover(Session({ session }));
		// The live worker at once: a start queued behind its exit waits for it. Then whatever that start forks.
		void queue.worker?.stop();
		await this.#enqueue(queue, async () => void (await queue.worker?.stop()));
	}

	retry(session: SessionId): void {
		this.#clearFailure(session);
		this.#runtime().sessions.retry(Session({ session }));
	}

	async remove(session: SessionId, context: Context): Promise<void> {
		// A trust boundary: the id comes from a plugin's server code, and the directory made of it is deleted. Checked
		// before anything stops or touches the file system: one directory below `workers/`, never `workers/` itself.
		const dir = this.#dirOf(session);
		if (!SESSION_ID.test(session) || dirname(resolve(dir)) !== resolve(this.#workers())) {
			throw invalid("args", `runner: ${JSON.stringify(session)} is no session id`);
		}
		context.abortSignal?.throwIfAborted();
		// The caller waits until its context aborts; the stop goes on without it (a worker of a session gone exits
		// either way), and nothing is deleted after the abort: a deletion begun before it finishes, and the call resolves
		// (it did what was asked).
		let begun = false;
		const removal = (async () => {
			await this.stop(session);
			// In the session's turn, after the stop: whatever a start queued meanwhile forked has stopped too.
			const queue = this.#queueOf(session);
			await this.#enqueue(queue, async () => {
				await queue.worker?.stop();
				context.abortSignal?.throwIfAborted();
				begun = true;
				await rm(dir, { recursive: true, force: true });
			});
		})();
		try {
			await awaitWithContext(removal, context);
		} catch (error) {
			if (!begun || context.abortSignal?.aborted !== true) throw error;
			await removal;
		}
	}

	async stored(context: Context): Promise<readonly SessionId[]> {
		try {
			// The caller waits for the read until its context aborts (a busy disk keeps nobody waiting past it).
			const entries = await awaitWithContext(readdir(this.#workers(), { withFileTypes: true }), context);
			// Only what a session's workers made: a name no session has is nobody's to delete. A stored directory's name
			// is the session's id it was made for (`#dirOf`).
			return entries
				.filter((entry) => entry.isDirectory() && SESSION_ID.test(entry.name))
				.map((entry) => entry.name as SessionId);
		} catch (error) {
			// No worker ever started here.
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
			throw error;
		}
	}

	state(): Readonly<Record<SessionId, WorkerState>> {
		const state: Record<SessionId, WorkerState> = {};
		for (const [session, { worker, failed }] of this.#queues) {
			if (failed !== undefined) state[session] = { status: "failed", reason: failed };
			// A fork that failed has no pid: its exit, a turn later, records the failure.
			else if (worker?.pid !== undefined) state[session] = stateOf(worker, worker.pid);
		}
		return state;
	}

	pids(): readonly number[] {
		return [...this.#queues.values()].flatMap(({ worker }) =>
			worker?.alive === true && worker.pid !== undefined ? [worker.pid] : [],
		);
	}

	async reload(context: Context): Promise<{ readonly hosts: readonly RolloutHost[] }> {
		// A rollout clears the failures (the new scripts may be the fix) and has the route resolve them again; a session
		// stopped after it failed stays stopped until `retry`.
		for (const [session, queue] of this.#queues) {
			if (queue.failed === undefined) continue;
			this.#clearFailure(session);
			this.#runtime().sessions.recover(Session({ session }));
		}
		const scripts = await this.#runtime().workerScripts(context);
		const excluded = this.#runtime().excluded();
		const entries = await Promise.all(
			[...this.#queues.values()].map((queue) => this.#reloadOf(queue, scripts, excluded)),
		);
		return { hosts: entries.filter((entry) => entry !== undefined) };
	}

	/**
	 * From `signal`'s abort (its object's end) the runner counts as closing: it refuses new starts, a start under way
	 * forks nothing, and a worker's lost link is the close's (nothing reported, nothing armed). Its workers stop at
	 * `close`.
	 */
	endsWith(signal: AbortSignal): void {
		signal.addEventListener(
			"abort",
			() => {
				this.#closing = true;
			},
			{ once: true },
		);
	}

	/**
	 * Refuses new starts (a start under way forks nothing), then stops every worker at once and resolves once each exit
	 * counted.
	 */
	async close(): Promise<void> {
		this.#closing = true;
		for (const queue of this.#queues.values()) {
			clearTimeout(queue.recovered?.clear);
			clearTimeout(queue.retrying);
		}
		await Promise.all([...this.#queues.values()].map((queue) => this.#closeWorker(queue)));
	}

	/**
	 * Forks session `queue.session`'s worker with the current scripts. They are read last: nothing waits between that
	 * read and the fork, and a rollout meanwhile waits for `forking`.
	 */
	async #fork(queue: WorkerQueue, context: Context): Promise<WorkerProcess> {
		const { session } = queue;
		const runtime = this.#runtime();
		const dir = this.#dirOf(session);
		const lock = `pi-roam-session:${dir}`;
		const scripts = await runtime.workerScripts(context);
		// After the last wait, in the step that forks: a close that started meanwhile found no worker to stop.
		if (this.#closing) throw closed();
		const excluded = runtime.excluded();
		const start = {
			kind: "start",
			session,
			dir,
			lock,
			idleMs: runtime.workerIdleMs,
			// Beside Node's compile cache (`node`), as the server keeps its own facets' code.
			codeCache: join(runtime.cacheDir, "v8"),
			scripts,
			excluded,
			contracts: runtime.worker.contracts,
		} as const;
		const worker = new WorkerProcess(runtime, start, START_MS, context);
		queue.worker = worker;
		void worker.started.then(() => {
			if (worker.status === "running") this.#refused(session, false);
		});
		void worker.gone.then((exit) => {
			if (queue.worker === worker) queue.worker = undefined;
			if (worker.outdated) this.#refused(session, true);
			if (exit.kind === "crash") this.#fail(queue, exit.reason, context);
			else if (exit.kind === "lost") this.#lost(queue, exit.reason, context);
			this.#forget(queue);
		});
		return worker;
	}

	/**
	 * `queue`'s running worker lost its link (`lost` says how) and exited: its session's next start forks again (the
	 * route resolves a held session again once its link dropped), unless it recovered less than a minute ago: a worker
	 * that loses every link then fails its session instead of restarting in a loop. Nothing once the runner closes: its
	 * sessions are the next runner's.
	 */
	#lost(queue: WorkerQueue, lost: string, context: Context): void {
		if (this.#closing) return;
		// Measured, not read from whether the clearing timer ran: on a stalled server that timer runs late.
		if (queue.recovered !== undefined && performance.now() - queue.recovered.at < RECOVERY_MS) {
			this.#fail(queue, `${lost} again within ${RECOVERY_MS / 1000} s of the last`, context);
			return;
		}
		this.#recovered(queue);
		reportError(`pi-roam runner: ${queue.session}: worker`, `${lost}; its next start forks again`, context);
	}

	/**
	 * Fails `queue`'s session for `reason` (a crash, a lost link again soon after a recovery) and arms its recovery
	 * after the backoff: the route then resolves it again for its holders, a stop asked meanwhile kept. Once the runner
	 * closes nothing is armed: its sessions are the next runner's.
	 */
	#fail(queue: WorkerQueue, reason: string, context: Context): void {
		queue.failed = reason;
		reportError(`pi-roam runner: ${queue.session}: worker`, reason, context);
		if (this.#closing) return;
		const now = performance.now();
		const before = queue.failures;
		const count = before !== undefined && now - before.at < FAILURES_MS ? before.count + 1 : 1;
		queue.failures = { count, at: now };
		clearTimeout(queue.retrying);
		queue.retrying = setTimeout(
			() => {
				queue.retrying = undefined;
				if (this.#closing) return;
				queue.failed = undefined;
				this.#recovered(queue);
				this.#runtime().sessions.recover(Session({ session: queue.session }));
			},
			Math.min(RETRY_MS * 2 ** (count - 1), RETRY_MAX_MS),
		);
		// It keeps nothing alive: a closing server does not wait for it.
		queue.retrying.unref();
	}

	/** Marks `queue`'s session recovered now: a lost link within the next minute fails it. */
	#recovered(queue: WorkerQueue): void {
		clearTimeout(queue.recovered?.clear);
		const clear = setTimeout(() => {
			queue.recovered = undefined;
			this.#forget(queue);
		}, RECOVERY_MS);
		// It keeps nothing alive: a closing server does not wait for it.
		clear.unref();
		queue.recovered = { at: performance.now(), clear };
	}

	/**
	 * Stops `queue`'s worker for the runner's close, a recover of its session asked first, for the next runner: the base
	 * holds it against a start the route has not settled (a worker the route never bound, ready or not), which then fails;
	 * a failed session (a crash) resolves again now; a live one is the route's to resolve again once its link closes. A
	 * stopped session stays stopped: the close is no `retry`.
	 */
	async #closeWorker(queue: WorkerQueue): Promise<void> {
		this.#runtime().sessions.recover(Session({ session: queue.session }));
		await queue.worker?.stop();
	}

	/** Clears session `session`'s failure and its count (a retry or new scripts may be the fix): its next start forks. */
	#clearFailure(session: SessionId): void {
		const queue = this.#queues.get(session);
		if (queue === undefined) return;
		this.#refused(session, false);
		clearTimeout(queue.retrying);
		queue.retrying = undefined;
		queue.failed = undefined;
		queue.failures = undefined;
		this.#forget(queue);
	}

	/**
	 * Ships `scripts` to `queue`'s worker unless it stops: once a start under way forked (it may have read the scripts
	 * before this rollout), and after the worker's earlier reloads; the plugins `excluded` first, when they changed. No
	 * result when it runs them already.
	 */
	async #reloadOf(
		queue: WorkerQueue,
		scripts: readonly PluginScript[],
		excluded: readonly PluginName[],
	): Promise<RolloutHost | undefined> {
		const worker = queue.worker ?? (await queue.forking);
		if (worker === undefined || worker.status === "stopping") return undefined;
		return worker.reload(scripts, excluded);
	}

	/** Where the sessions' workers keep what they keep, one directory per session. */
	#workers(): string {
		return join(this.#runtime().dataDir, "workers");
	}

	/** Where session `session`'s workers keep what they keep: their store, their lock. */
	#dirOf(session: SessionId): string {
		return join(this.#workers(), session);
	}

	/** Session `session`'s worker queue, made by its first use. */
	#queueOf(session: SessionId): WorkerQueue {
		let queue = this.#queues.get(session);
		if (queue === undefined) {
			queue = {
				session,
				tail: Promise.resolve(),
				pending: 0,
				worker: undefined,
				forking: undefined,
				failed: undefined,
				retrying: undefined,
				failures: undefined,
				recovered: undefined,
			};
			this.#queues.set(session, queue);
		}
		return queue;
	}

	/** Runs `operation` after the session's earlier ones; the tail keeps only that it ended, never its value. */
	#enqueue<T>(queue: WorkerQueue, operation: () => Promise<T>): Promise<T> {
		queue.pending++;
		const run = queue.tail.then(operation);
		const done = (): void => {
			queue.pending--;
			this.#forget(queue);
		};
		queue.tail = run.then(done, done);
		return run;
	}

	/** Forgets `queue` once it has no operation, no worker, no failure and no recovery within the last minute. */
	#forget(queue: WorkerQueue): void {
		const { pending, worker, failed, recovered } = queue;
		if (pending > 0 || worker !== undefined || failed !== undefined || recovered !== undefined) return;
		if (this.#queues.get(queue.session) === queue) this.#queues.delete(queue.session);
	}
}

/**
 * `worker`'s state (its process `pid`): a starting one that has not said it holds its session's lock yet waits for it.
 */
function stateOf(worker: WorkerProcess, pid: number): WorkerState {
	const { status } = worker;
	if (status === "starting" && !worker.locked) return { status, pid, waiting: "lock" };
	return { status, pid };
}

/** What a start rejects with once the runner closes: its holders wait for the next runner. */
function closed(): ChordError {
	return new ChordError({ code: "unavailable", message: "runner: closed" });
}
