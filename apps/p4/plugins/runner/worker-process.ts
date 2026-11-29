// One session worker as a forked process: a process group of its own (killed as one at its end; the tools' processes
// get groups of their own, which the worker kills itself, with the harness core, ERNDL-855), its IPC link made at the
// fork. It ships reloads one after another, knows what the worker runs from what the worker says (`PluginRuntime.runs`
// with `ready` and each reload's answer), and counts its exit only once its link closed and the commits its calls
// queued in the server's store settled, so nothing it reported lands after it. A worker whose link is gone, by either
// side, gets the grace to exit and is killed after it.

import { type ChildProcess, type ForkOptions, fork, type SpawnOptions } from "node:child_process";
import { join } from "node:path";
import { type Context, type IpcPort, ipcLink, reportError } from "@earendil-works/p4/v1";
import {
	type FromWorker,
	type PluginScript,
	type RolloutHost,
	type Runs,
	type ServerRuntime,
	type ToWorker,
	uncrossed,
	uncrossedReport,
	workerControl,
	workerMessage,
} from "@earendil-works/p4/v1/server";
import { type LinkClosed, TellingLink } from "./telling-link.ts";

/** How a worker's exit ended: asked (a stop, or the worker leaving idle), or a crash with its reason. */
export type Exit = { readonly kind: "clean" } | { readonly kind: "crash"; readonly reason: string };

/**
 * What settles a reload: the worker's answer; a send that failed (the worker never got it); its exit (a reload it never
 * answers, or one queued after it).
 */
type ReloadReply =
	| Extract<FromWorker, { readonly kind: "reloaded" | "reload_failed" }>
	| { readonly kind: "unsent"; readonly error: Error }
	| { readonly kind: "exited" };

/** How long a worker gets to exit once it was asked to stop or its link is gone, before its process group is killed. */
const GRACE_MS = 5000;

/** A worker process of a session. */
export class WorkerProcess {
	readonly link: TellingLink;
	/** Resolves once its exit counts. */
	readonly gone: Promise<Exit>;
	status: "starting" | "running" | "stopping" = "starting";
	readonly #process: ChildProcess;
	readonly #session: string;
	/** The start's context: what the worker reports later is reported in it. */
	readonly #context: Context;
	/** The set it was started with: a rollout of that set has nothing to ship while it starts. */
	readonly #startSet: readonly PluginScript[];
	/** What it runs, as it said with `ready` and each reload's answer; `undefined` until `ready`. */
	#runs: Runs | undefined;
	/** Settles once it is ready or exited: the worker takes reloads only after its start. */
	readonly #started = Promise.withResolvers<void>();
	/** Its reloads, one after another, the first after its start. */
	#reloading: Promise<unknown> = this.#started.promise;
	/** How many reloads are queued and not settled: with none, a rollout is decided at once. */
	#queued = 0;
	#reloaded: ((reply: ReloadReply) => void) | undefined;
	/** How it exited, once it did: nothing is armed after it, and a reload whose turn comes after settles with it. */
	#exit: Exit | undefined;
	/** Whether it said it holds its session's lock: a start that times out without it waited for a previous worker. */
	#locked = false;
	/** Why its exit is a crash whatever its code: its start timed out, or its link was lost. */
	#cause: string | undefined;
	readonly #startTimer: ReturnType<typeof setTimeout>;
	/** The kill after the grace: armed once, by a stop or a link gone, whichever comes first. */
	#grace: ReturnType<typeof setTimeout> | undefined;

	/**
	 * Forks the worker `start` describes on `runtime`'s server, in `context`'s work (the route's start); one not ready
	 * within `startMs` is killed.
	 */
	constructor(
		runtime: ServerRuntime,
		start: Extract<ToWorker, { readonly kind: "start" }>,
		startMs: number,
		context: Context,
	) {
		this.#session = start.session;
		this.#context = context;
		this.#startSet = start.scripts;
		// `fork` hands its options to `spawn`, which takes `windowsHide`; Node's types leave it out of `ForkOptions`.
		const options: ForkOptions & Pick<SpawnOptions, "windowsHide"> = {
			execArgv: [...runtime.worker.execArgv],
			env: { ...process.env, NODE_COMPILE_CACHE: join(runtime.dataDir, "cache", "node") },
			detached: true,
			windowsHide: true,
			serialization: "advanced",
			stdio: ["ignore", "inherit", "inherit", "ipc"],
		};
		this.#process = fork(runtime.worker.entry, [], options);
		// A forked child is an IPC port.
		this.link = new TellingLink(ipcLink(this.#process as unknown as IpcPort), (closed) => this.#linkClosed(closed));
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
			// Before its exit counts: what the channel still holds is never handled, and the calls it made are aborted (the
			// channel closes by itself only later, on its own event), so no commit is queued after the store settled. Ended,
			// not closed: the exit tells, so nothing arms a kill of a process group that may be another's by now.
			this.link.end();
			this.#started.resolve();
			this.#reloaded?.({ kind: "exited" });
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
	 * still ships.
	 */
	reload(scripts: readonly PluginScript[]): Promise<RolloutHost | undefined> {
		if (this.#queued === 0 && this.#exit === undefined && this.#runsNow(scripts)) return Promise.resolve(undefined);
		this.#queued++;
		const reload = this.#reloading.then(() => this.#turn(scripts));
		this.#reloading = reload;
		return reload;
	}

	/** How its process's exit with `code` or `signal` counts. */
	#exitOf(code: number | null, signal: NodeJS.Signals | null): Exit {
		// Asked to stop (or leaving idle) and gone by itself with 0, or killed after the grace. A non-zero code is its own
		// close failing: its store may not have settled.
		if (this.status === "stopping" && (code === 0 || signal !== null)) return { kind: "clean" };
		return { kind: "crash", reason: this.#cause ?? `exited (${signal ?? `code ${code}`})` };
	}

	/**
	 * Its link is gone. Closed by the server (the route's heartbeat, a protocol error, the server's close): unless a
	 * stop was asked, its exit is a crash with that reason. Closed by the worker (it exits, or it dropped its IPC channel
	 * and lives on): its exit decides. Either way it gets the grace to exit, then its group is killed. Never told after
	 * its exit: the exit ends the link without telling.
	 */
	#linkClosed(closed: LinkClosed): void {
		if (closed.by === "server" && this.status !== "stopping")
			this.#cause ??= "its link was lost (closed by the server)";
		this.#grace ??= setTimeout(() => {
			// Read when the grace ends: a stop asked after the close is that stop.
			if (this.status !== "stopping")
				this.#cause ??= `its link closed and it did not exit within ${GRACE_MS / 1000} s`;
			this.#kill();
		}, GRACE_MS);
	}

	/** Whether it runs `scripts` now: what it says once ready, else the set it was started with. */
	#runsNow(scripts: readonly PluginScript[]): boolean {
		return this.#runs === undefined ? sameSet(this.#startSet, scripts) : runsAll(this.#runs, scripts);
	}

	/** A reload's turn: nothing when it runs `scripts` already, else it ships them (settled by its exit, once it exited). */
	#turn(scripts: readonly PluginScript[]): Promise<RolloutHost | undefined> {
		if (this.#exit !== undefined || this.#runs === undefined || !runsAll(this.#runs, scripts))
			return this.#ship(scripts);
		this.#queued--;
		return Promise.resolve(undefined);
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
			case "exited":
				return this.#exit?.kind === "crash"
					? { kind: "failed", host, error: new Error(`worker: ${this.#exit.reason}`) }
					: { kind: "stopped", host };
		}
	}

	/** A control message from the worker. */
	#control(message: FromWorker | undefined): void {
		switch (message?.kind) {
			case "locked":
				this.#locked = true;
				return;
			case "ready":
				clearTimeout(this.#startTimer);
				if (this.status === "starting") this.status = "running";
				this.#runs = message.runs;
				this.#started.resolve();
				if (message.report.failed.length > 0) {
					reportError(`p4 runner: ${this.#session}: plugins failed`, message.report.failed, this.#context);
				}
				return;
			case "closed":
				// It leaves idle: one that then hangs is killed after the grace, or its session's next start would wait.
				void this.stop();
				return;
			case "reloaded":
			case "reload_failed":
				this.#runs = message.runs;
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

/**
 * Whether a start's set is `scripts`: the same plugins, each script at its digest, each failed build the same build
 * (an unchanged plugin keeps its build in the plugins component's set; a new failing build is a change).
 */
function sameSet(started: readonly PluginScript[], scripts: readonly PluginScript[]): boolean {
	if (started.length !== scripts.length) return false;
	const builds = new Map(started.map(({ plugin, built }) => [plugin.name, built]));
	return scripts.every(({ plugin, built }) => {
		const before = builds.get(plugin.name);
		return built.kind === "script" ? before?.kind === "script" && before.digest === built.digest : before === built;
	});
}

/**
 * Whether a worker that says it runs `runs` runs exactly `scripts`: the same plugins, each at its script's digest. A
 * plugin whose build failed is never run: its set ships every time (a fixed build ships at once).
 */
function runsAll(runs: Runs, scripts: readonly PluginScript[]): boolean {
	return (
		runs.size === scripts.length &&
		scripts.every(({ plugin, built }) => built.kind === "script" && runs.get(plugin.name) === built.digest)
	);
}
