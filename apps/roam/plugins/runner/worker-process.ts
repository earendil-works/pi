// One session worker as a forked process, its IPC link made at the fork.
// Its process group is its own, killed as one at its end; the tools' processes get groups of their own, which the
// worker kills itself. Its exit counts only once its link closed and the commits its calls queued in the server's store
// settled, so nothing it reported lands after it. A worker whose link is gone, by either side, gets the grace to exit
// and is killed after it; a running one's exit then is a lost link (its session may start again), not a crash. The
// server's close, which ends the start's context before it closes the links, stops every worker, starting or running.
//
// It ships reloads one after another, knows what the worker runs from what the worker says, and decides a rollout as
// Chord's workers do (`sameStart` before `ready`, `runsAll` after), keeping no plugin code for it. Each report to the
// base names this process by its number (the server's clock at its fork), so the owner's `pi.control.plugins` shows
// each running worker's failures.

import { type ChildProcess, type ForkOptions, fork, type SpawnOptions } from "node:child_process";
import { join } from "node:path";
import {
	ChordError,
	type ChordStore,
	type Context,
	type IpcPort,
	ipcLink,
	type PluginName,
	type RouteHandle,
	reportError,
	type Session,
	type SessionId,
	TellingLink,
} from "@earendil-works/pi-roam/v1";
import {
	type FromWorker,
	type PluginScript,
	type RolloutHost,
	type Runs,
	runsAll,
	type ServerRuntime,
	type StartSet,
	sameStart,
	startSetOf,
	type ToWorker,
	uncrossed,
	uncrossedReport,
	type WorkerIncarnation,
	workerControl,
	workerMessage,
} from "@earendil-works/pi-roam/v1/server";

/**
 * What the runner reads of the server's runtime (read at each use): where workers keep what they keep and how they
 * start, the scripts they get, the store's queued commits an exit waits for, and the route's controls of a session.
 */
export type RunnerRuntime = Pick<
	ServerRuntime,
	"dataDir" | "cacheDir" | "worker" | "workerIdleMs" | "workerScripts" | "excluded" | "workerReported"
> & {
	readonly store: Pick<ChordStore, "settled">;
	readonly sessions: Pick<RouteHandle<typeof Session>, "suspend" | "retry" | "recover">;
};

/**
 * How a worker's exit ended: asked (a stop, or the worker leaving idle); a lost link of a running worker, closed by the
 * server (its heartbeat, a protocol error) or by the worker (its own heartbeat found the server silent), which its
 * session may recover from; or a crash. Each but a clean exit with its reason.
 */
export type Exit = { readonly kind: "clean" } | { readonly kind: "lost" | "crash"; readonly reason: string };

/**
 * What it runs as a rollout decides from it: until `ready` the set it was started with (its digests with their
 * directories and failed builds, never the builds' sources: a starting worker is decided without waiting for its
 * `ready`), then what it said it runs with `ready` and each reload's answer.
 */
type WorkerRuns =
	| { readonly kind: "starting"; readonly start: StartSet }
	| { readonly kind: "said"; readonly runs: Runs };

/**
 * What settles a reload: the worker's answer; a send that failed (the worker never got it); its exit (a reload it never
 * answers, or one queued after it).
 */
type ReloadReply =
	| Extract<FromWorker, { readonly kind: "reloaded" | "reload_failed" | "ending" }>
	| { readonly kind: "unsent"; readonly error: Error }
	| { readonly kind: "exited" };

/** How long a worker gets to exit once it was asked to stop or its link is gone, before its process group is killed. */
export const GRACE_MS = 5000;

/** A worker process of a session. */
export class WorkerProcess {
	readonly link: TellingLink;
	/** Resolves once its exit counts. */
	readonly gone: Promise<Exit>;
	status: "starting" | "running" | "stopping" = "starting";
	readonly #process: ChildProcess;
	readonly #session: SessionId;
	/**
	 * Its number in its reports: the server's monotonic clock at its fork, above every earlier worker's of the session.
	 */
	readonly #incarnation: WorkerIncarnation;
	/** Where its plugins' reports go (`ServerRuntime.workerReported`): its `ready`, each reload, its exit. */
	readonly #reported: RunnerRuntime["workerReported"];
	/**
	 * The start's context (the route's): what the worker reports later is reported in it, and once it ended (the server's
	 * close) a link the server closes is a stop.
	 */
	readonly #context: Context;
	/** What it runs, as a rollout decides from it. */
	#runs: WorkerRuns;
	/** The plugins excluded on purpose it was last told (with its start, then by `excluded`): its reporter's filter. */
	#excluded: readonly PluginName[];
	/** Settles once it is ready or exited: the worker takes reloads only after its start. */
	readonly #started = Promise.withResolvers<void>();
	/** Its reloads, one after another, the first after its start: only that each ended, never a reload's result. */
	#reloading: Promise<void> = this.#started.promise;
	/** How many reloads are queued and not settled: with none, a rollout is decided at once. */
	#queued = 0;
	#reloaded: ((reply: ReloadReply) => void) | undefined;
	/** How it exited, once it did: nothing is armed after it, and a reload whose turn comes after settles with it. */
	#exit: Exit | undefined;
	/** Whether the code on disk no longer speaks with this server: it said so and exits. */
	#outdated = false;
	/** Whether it said it holds its session's lock: a start that times out without it waited for a previous worker. */
	#locked = false;
	/** Why its exit is a crash whatever its code: its start timed out, or its link was lost before it was ready. */
	#cause: string | undefined;
	/**
	 * Its link went away while it ran, no stop asked: by whom, and whether that decides its exit as a lost link (the
	 * server's close, or the grace running out); after the worker's own close its exit's code decides.
	 */
	#lost: { readonly by: "server" | "worker"; decided: boolean } | undefined;
	readonly #startTimer: ReturnType<typeof setTimeout>;
	/** The kill after the grace: armed once, by a stop or a link gone, whichever comes first. */
	#grace: ReturnType<typeof setTimeout> | undefined;

	/**
	 * Forks the worker `start` describes on `runtime`'s server, in `context`'s work (the route's start); one not ready
	 * within `startMs` is killed.
	 */
	constructor(
		runtime: RunnerRuntime,
		start: Extract<ToWorker, { readonly kind: "start" }>,
		startMs: number,
		context: Context,
	) {
		this.#session = start.session;
		// Taken before the fork: the runner forks a session's next worker only after this one's exit counted.
		this.#incarnation = performance.now();
		this.#reported = runtime.workerReported;
		this.#context = context;
		this.#runs = { kind: "starting", start: startSetOf(start.scripts) };
		this.#excluded = start.excluded;
		// `fork` hands its options to `spawn`, which takes `windowsHide`; Node's types leave it out of `ForkOptions`.
		const options: ForkOptions & Pick<SpawnOptions, "windowsHide"> = {
			execArgv: [...runtime.worker.execArgv],
			// The worker's alone: it takes the variable out of its environment first (`src/worker.ts`).
			env: { ...process.env, NODE_COMPILE_CACHE: join(runtime.cacheDir, "workers") },
			detached: true,
			windowsHide: true,
			serialization: "advanced",
			stdio: ["ignore", "inherit", "inherit", "ipc"],
		};
		this.#process = fork(runtime.worker.entry, [], options);
		// A forked child is an IPC port.
		this.link = new TellingLink(ipcLink(this.#process as unknown as IpcPort), {
			linkLost: () => this.#linkGone("server"),
			linkClosed: () => this.#linkGone("worker"),
		});
		const exited = Promise.withResolvers<Exit>();
		this.gone = exited.promise;
		this.#startTimer = setTimeout(() => {
			const within = `did not start within ${startMs / 1000} s`;
			this.#cause ??= this.#locked
				? within
				: `${within}: the session's previous worker still holds the session's lock (it has not exited)`;
			this.#kill();
		}, startMs);
		const ended = (exit: Exit): void => {
			// First: a stop or a reload's turn from now on sees the exit.
			this.#exit = exit;
			clearTimeout(this.#startTimer);
			clearTimeout(this.#grace);
			// However the leader ended, nothing it spawned outlives it.
			this.#kill();
			// Before its exit counts: what the channel still holds is never handled, and the calls it made are aborted
			// (the channel closes by itself only later, on its own event), so no commit is queued after the store settled.
			// Ended, not closed: the exit tells, so nothing arms a kill of a process group that may be another's by now.
			this.link.end();
			this.#started.resolve();
			this.#reloaded?.({ kind: "exited" });
			// Before its exit counts: the session's next worker, which waits for it, reports after it.
			this.#reported(this.#session, { kind: "exited", incarnation: this.#incarnation });
			void runtime.store.settled().then(() => exited.resolve(exit));
		};
		this.#process.on("message", (message: unknown) => this.#control(workerControl<FromWorker>(message)));
		this.#process.once("exit", (code, signal) => ended(this.#exitOf(code, signal)));
		this.#process.once("error", (error) => {
			// A fork that failed has no pid and no `exit`.
			if (this.#process.pid === undefined) ended({ kind: "crash", reason: `fork failed: ${error.message}` });
		});
		this.#process.send(workerMessage(start));
	}

	/** Settles once it is ready (`status` is `running` then) or exited. */
	get started(): Promise<void> {
		return this.#started.promise;
	}

	/** Whether it exits because the code on disk no longer speaks with this server. */
	get outdated(): boolean {
		return this.#outdated;
	}

	/** Whether it said it holds its session's lock. */
	get locked(): boolean {
		return this.#locked;
	}

	/** Its process id; `undefined` when the fork gave none (it failed: its exit follows at once). */
	get pid(): number | undefined {
		return this.#process.pid;
	}

	/** Whether its process lives: forked and not exited (its exit may not count yet). */
	get alive(): boolean {
		return this.#process.pid !== undefined && this.#exit === undefined;
	}

	/**
	 * Asks it to shut down and kills its group after the grace (one armed already by a link gone stays); a stop asked
	 * once counts, whatever ended its link before, so its exit is clean. Once it exited, nothing is left to stop.
	 * Resolves once its exit counts.
	 */
	stop(): Promise<Exit> {
		if (this.#exit !== undefined || this.status === "stopping") return this.gone;
		this.status = "stopping";
		if (this.#process.connected) this.#process.send(workerMessage({ kind: "shutdown" }), () => {});
		this.#grace ??= setTimeout(() => this.#kill(), GRACE_MS);
		return this.gone;
	}

	/**
	 * Ships `scripts` after its start and its outstanding reloads: the report, the error, or `stopped`/`failed` once it
	 * exited (a send to a child that is gone settles too); no result when it runs them already. Decided at once when
	 * nothing is queued: while it starts by the set it was started with (it waits for no `ready`), once ready by what it
	 * says it runs; else at its turn, by what it runs then. A reload back to what it runs, behind one not answered yet,
	 * still ships. The plugins `excluded` go first, at once, when they changed since it was last told: its reporter's
	 * filter needs no reload, and an exclusion of a plugin with no worker facet changes no script.
	 */
	reload(scripts: readonly PluginScript[], excluded: readonly PluginName[]): Promise<RolloutHost | undefined> {
		this.#tell(excluded);
		if (this.#queued === 0 && this.#exit === undefined && this.#runsNow(scripts)) {
			this.#skipped();
			return Promise.resolve(undefined);
		}
		this.#queued++;
		const reload = this.#reloading.then(() => this.#turn(scripts));
		// The queue keeps that the reload ended: its result is its caller's alone.
		this.#reloading = reload.then(() => {});
		return reload;
	}

	/** Tells it the plugins `excluded` when they differ from what it was last told, unless it exited. */
	#tell(excluded: readonly PluginName[]): void {
		const told = this.#excluded;
		if (excluded.length === told.length && excluded.every((name, i) => name === told[i])) return;
		this.#excluded = excluded;
		if (this.#exit === undefined && this.#process.connected)
			this.#process.send(workerMessage({ kind: "excluded", names: excluded }), () => {});
	}

	/** How its process's exit with `code` or `signal` counts. */
	#exitOf(code: number | null, signal: NodeJS.Signals | null): Exit {
		// Asked to stop (or leaving idle) and gone by itself with 0, or killed after the grace. A non-zero code is its
		// own close failing: its store may not have settled.
		if (this.status === "stopping") {
			if (code === 0 || signal !== null) return { kind: "clean" };
		} else if (this.status === "running" && (code === 0 || this.#lost?.decided === true)) {
			// A running worker exits 0 unasked only once its link is gone (its `disconnect`: its own heartbeat closed it),
			// whether or not its channel's close was handled here before its exit (a stalled server meets both at once). A
			// non-zero code or a signal before the grace is its own failure.
			return { kind: "lost", reason: `lost its link (closed by the ${this.#lost?.by ?? "worker"})` };
		}
		return { kind: "crash", reason: this.#cause ?? `exited (${signal ?? `code ${code}`})` };
	}

	/**
	 * Its link is gone. The server's close is a stop: the route's context, its start's, ends before the server closes
	 * the workers' links, so a link the server closes after that end stops it, starting or running (an exit 0 or the
	 * grace's kill is clean, a non-zero exit its own close failing). Else, unless a stop was asked: a running worker's
	 * exit is a lost link, decided at once when the server closed it (the route's heartbeat, a protocol error), else by
	 * its exit (it exits 0 once its own heartbeat closed the link, or it dropped its IPC channel and lives on); a starting
	 * one's is a crash, its reason the server's closing of the link, else its exit's. Either way it gets the grace to
	 * exit, then its group is killed. Never told after its exit: the exit ends the link without telling.
	 */
	#linkGone(by: "server" | "worker"): void {
		if (by === "server" && this.#context.abortSignal?.aborted === true) this.status = "stopping";
		else if (this.status === "running") this.#lost = { by, decided: by === "server" };
		else if (by === "server" && this.status === "starting")
			this.#cause ??= "its link was lost (closed by the server)";
		this.#grace ??= setTimeout(() => {
			// Read when the grace ends: a stop asked after the close is that stop.
			if (this.#lost !== undefined) this.#lost.decided = true;
			else if (this.status !== "stopping")
				this.#cause ??= `its link closed and it did not exit within ${GRACE_MS / 1000} s`;
			this.#kill();
		}, GRACE_MS);
	}

	/** Whether it runs `scripts` now: what it says once ready, else the set it was started with. */
	#runsNow(scripts: readonly PluginScript[]): boolean {
		return this.#runs.kind === "starting" ? sameStart(this.#runs.start, scripts) : runsAll(this.#runs.runs, scripts);
	}

	/**
	 * A reload's turn, after its start: nothing when it runs `scripts` already, else it ships them (settled by its exit,
	 * once it exited). A worker that exited before `ready` is still `starting`: its turn ships, and the exit settles it.
	 */
	#turn(scripts: readonly PluginScript[]): Promise<RolloutHost | undefined> {
		if (this.#exit !== undefined || this.#runs.kind === "starting" || !runsAll(this.#runs.runs, scripts))
			return this.#ship(scripts);
		this.#queued--;
		this.#skipped();
		return Promise.resolve(undefined);
	}

	/**
	 * A reload it ships nothing for: once ready, it runs the set (`runsAll` holds only when every script runs at its
	 * digest from its directory and no build failed), so its report is that nothing fails there; while it starts its
	 * `ready` reports.
	 */
	#skipped(): void {
		if (this.#runs.kind === "said") this.#reported(this.#session, { kind: "runs", incarnation: this.#incarnation });
	}

	/** Sends `scripts` unless it exited. */
	#ship(scripts: readonly PluginScript[]): Promise<RolloutHost | undefined> {
		return new Promise((resolve) => {
			const settle = (entry: RolloutHost | undefined): void => {
				this.#reloaded = undefined;
				this.#queued--;
				resolve(entry);
			};
			if (this.#exit !== undefined) return settle(this.#entry({ kind: "exited" }));
			const answered = (reply: ReloadReply): void => settle(this.#entry(reply));
			this.#reloaded = answered;
			this.#process.send(workerMessage({ kind: "reload", scripts }), (error: Error | null) => {
				if (error !== null && this.#reloaded === answered) answered({ kind: "unsent", error });
			});
		});
	}

	/** A reload's result from `reply`. */
	#entry(reply: ReloadReply): RolloutHost {
		const host = this.#session;
		switch (reply.kind) {
			case "reloaded":
				return { kind: "reloaded", host, report: uncrossedReport(reply.report) };
			case "reload_failed":
				return { kind: "failed", host, error: uncrossed(reply.error) };
			case "unsent":
				return { kind: "failed", host, error: reply.error };
			case "ending":
				return { kind: "stopped", host };
			case "exited":
				// A lost link interrupted it, as a crash does: its session's next worker runs the new set, but this rollout
				// did not reach it.
				return this.#exit === undefined || this.#exit.kind === "clean"
					? { kind: "stopped", host }
					: {
							kind: "failed",
							host,
							error: new ChordError({ code: "unavailable", message: `runner: ${this.#exit.reason}` }),
						};
		}
	}

	/** A control message from the worker. */
	#control(message: FromWorker | undefined): void {
		switch (message?.kind) {
			case "outdated":
				this.#outdated = true;
				this.#cause ??= "can't run: Pi's code on disk changed since this server started; restart Pi";
				return;
			case "locked":
				this.#locked = true;
				return;
			case "ready":
				clearTimeout(this.#startTimer);
				if (this.status === "starting") this.status = "running";
				this.#runs = { kind: "said", runs: message.runs };
				this.#started.resolve();
				this.#reported(this.#session, {
					kind: "ready",
					incarnation: this.#incarnation,
					report: uncrossedReport(message.report),
				});
				if (message.report.failed.length > 0) {
					reportError(`pi-roam runner: ${this.#session}: plugins failed`, message.report.failed, this.#context);
				}
				return;
			case "closed":
				// It leaves idle: one that then hangs is killed after the grace, or its session's next start would wait.
				void this.stop();
				return;
			case "reloaded":
				this.#runs = { kind: "said", runs: message.runs };
				this.#reported(this.#session, {
					kind: "reloaded",
					incarnation: this.#incarnation,
					report: uncrossedReport(message.report),
				});
				this.#reloaded?.(message);
				return;
			case "reload_failed":
				this.#runs = { kind: "said", runs: message.runs };
				this.#reloaded?.(message);
				return;
			case "ending":
				// It takes no reload while it ends: the rollout goes on, its session's next worker runs the new code.
				this.#reloaded?.(message);
		}
	}

	/** Kills its process group; the child alone when it has no group. */
	#kill(): void {
		const pid = this.#process.pid;
		if (pid === undefined) return;
		try {
			process.kill(-pid, "SIGKILL");
		} catch {
			this.#process.kill("SIGKILL");
		}
	}
}
