// The workers component (slice 10 §3, §4; decision "Slice 10's points"): a forked worker process per address of one
// host kind, started on demand by the route it owns, stopped when idle, never restarted by itself (R2): a crash, a
// `fatal` or a failed start leaves the address failed until `retry` or a rollout. A running worker's lost link is a
// stop its holders start a new worker after, once a minute (decision "A lost worker link is recovered from"). A stop
// asked while a start runs is that start's: the link the route refuses for the suspension, or a child that dies before
// it returned one, ends as the stop, never as a failure.
// Per address, a child's events are recorded on that child as they happen; starts and stops run one after another.
// A worker's exit is published only after its link's work ended (decision "A worker's exit is published after its
// link's work ended"): no call of an exited worker runs, and no change it made lands, once `state` says it is gone.
// Every worker is forked from the kind's worker base, bundled once by `build` (the kit: right after the server
// listens; a start waits for it, and fails when it did not build; decision "Workers start from the base code the server
// booted with").

import type { Context } from "../../context/index.ts";
import { awaitWithContext, BACKGROUND_CONTEXT, withAbortSignal } from "../../context/index.ts";
import type { Address, HostKind, KindShape } from "../../contracts/index.ts";
import type { Params } from "../../contracts/internal.ts";
import { ChordError, type Principal } from "../../data/index.ts";
import type { Host, RouteHandle, RouteOptions } from "../../host/index.ts";
import type { JsonValue } from "../../json.ts";
import { Batch, type BatchError, Source } from "../../state/internal.ts";
import type { ChordStore, Store } from "../../store/store.ts";
import type { Watchable } from "../../watch.ts";
import type { BaseInputs } from "../plugins/base-inputs.ts";
import type { BuiltFacet } from "../plugins/build.ts";
import type { Plugins, RolloutHost, RolloutStep } from "../plugins/plugins.ts";
import type { PluginScript } from "../plugins/runtime.ts";
import { buildWorkerBase, type WorkerBase } from "./base.ts";
import {
	type CrossedError,
	type CrossedReport,
	type FromWorker,
	type Runs,
	uncrossed,
	uncrossedReport,
} from "./control.ts";
import { clearStaleLock } from "./lock.ts";
import { type Exit, WorkerProcess } from "./process.ts";

/** What `createWorkers` takes. `kind`, `entry`, `execArgv` and `env` are bootstrap; the functions are called per use. */
export type WorkersOptions<P extends Principal, K extends KindShape> = {
	/** The facet kind its workers load (`"worker"`), shipped by the plugins component. */
	readonly kind: string;
	/**
	 * The worker's entry module (it calls `workerMain`), bundled with the base code it imports by `build`; its Node flags
	 * (their `--conditions` resolve the bundle's imports too) and its environment.
	 */
	readonly entry: string;
	readonly execArgv?: readonly string[];
	readonly env?: Readonly<Record<string, string>>;
	/**
	 * The private directory the worker base's files are written into at the first fork, its own while the component is
	 * open (emptied first, removed at `close`; never touched after it, so a later start may own it then): one that stays
	 * the same between starts lets Node's compile cache know them; none: a new temporary directory.
	 */
	readonly baseDir?: string;
	/**
	 * Node's compile cache for the workers (`NODE_COMPILE_CACHE` in their environment unless `env` sets it): forks load
	 * the base and the packages it imports from compiled code; none: the server's environment decides.
	 */
	readonly compileCache?: string;
	/** The route's `authorize`: whether `principal` may reach `address` (synchronous). */
	readonly authorize: (principal: P, address: Address<K>) => boolean;
	/**
	 * The route's admission (`RouteOptions.admit`, slice 14 §2.3), passed through: no worker starts for a principal the
	 * decision does not allow. It reads only contracts the app's API owns (base code never reloads).
	 */
	readonly admit?: RouteOptions<P, K>["admit"];
	/** Who the worker at `address` is (stamped on its link). */
	readonly principal: (address: Address<K>) => P;
	/** The worker's start data (JSON), before each start; abortable (`close`), a throw fails the start. */
	readonly start: (address: Address<K>, context: Context) => Promise<JsonValue> | JsonValue;
	/** The lock one live worker of `address` holds (across processes). */
	readonly lock: (address: Address<K>) => string;
	/** How long a worker idles before it is stopped: 5 minutes by default. */
	readonly idleMs?: () => number;
	/**
	 * The server host's store, the one its `createHost` got: a worker's exit is published once the commits queued in it
	 * before the exit settled. Required, so it is not forgotten: `undefined` only for a host without a store (nothing
	 * is waited for then).
	 */
	readonly store: Store | undefined;
	readonly plugins: Plugins;
	/** A worker's output; without it, mirrored to this process's own. */
	readonly onOutput?: (address: Address<K>, stream: "stdout" | "stderr", chunk: Uint8Array) => void;
	readonly onError: (error: WorkersError) => void;
};

/**
 * One address's worker (R5): running or on its way, or failed (until `retry` or a rollout) with a public error: a fixed
 * message (`worker failed to start`, `worker exited (SIGSEGV)`) or the child's redacted `fatal`. `incarnation` is this
 * run of the worker's host, the `ctx.incarnation` of every call it makes: there from its link's handshake on, so
 * before its first call is handled (also one its startup makes, long before `running`); absent before.
 */
export type WorkerState =
	| {
			readonly status: "starting" | "running" | "stopping";
			readonly pid: number;
			readonly startedAt: number;
			readonly incarnation?: string;
	  }
	| { readonly status: "failed"; readonly error: CrossedError; readonly at: number };

/** What the component reports (and the state's watch listeners that threw). */
export type WorkersError =
	| {
			readonly kind: "worker_failed";
			readonly address: string;
			/** The full error (a start's throw, a crash, the child's `fatal`): for the app's logs, never public. */
			readonly error: unknown;
			readonly stderrTail?: string;
	  }
	| {
			/** The app's `authorize` threw: the hold is refused (`forbidden`), the error stays private. */
			readonly kind: "authorize_failed";
			readonly address: string;
			readonly error: unknown;
	  }
	| {
			readonly kind: "worker_exited";
			readonly address: string;
			readonly code: number | null;
			readonly signal: string | null;
	  }
	| {
			/** A running worker's link was lost (the heartbeat, a protocol error): it was stopped, its holders start anew. */
			readonly kind: "worker_link_lost";
			readonly address: string;
			readonly error: unknown;
	  }
	| BatchError;

/** How a worker base's build ended: built (the files it read), or failed (esbuild's failure). */
export type WorkersBuilt =
	| { readonly kind: "built"; readonly inputs: BaseInputs }
	| { readonly kind: "failed"; readonly error: unknown };

/** The workers component. */
export interface Workers<K extends KindShape> {
	/**
	 * Per address key its `WorkerState`; no entry when stopped or never started. A JSON watchable. A worker's entry
	 * goes (or turns `failed`) only after its link's work ended: its link is closed first, which aborts the calls it
	 * made (a transaction under a call's `ctx` not yet at its commit is refused) and drops what it sent and was not
	 * handled yet, and the commits those calls had queued in `store` settled. So nothing an exited worker reported is
	 * handled or lands after its exit shows here, and its successor starts after that: an app needs no check of its own
	 * against reports of a worker that is gone.
	 */
	readonly state: Watchable<Readonly<Record<string, WorkerState>>>;
	/**
	 * Bundles the worker base, once (a start waits for it, and starts it when nothing did). Never rejects: how it ended
	 * (`built`: the files it was built from with their bytes' hashes, the app's base code for its workers). Every start
	 * fails while it failed.
	 */
	build(): Promise<WorkersBuilt>;
	/** How the build ended, once it did. */
	readonly built: WorkersBuilt | undefined;
	/**
	 * Suspends `address` while it has holders (`RouteHandle.suspend`), then stops its worker: one a start under way forks
	 * too (the route refuses the link it returns while the address is still suspended), as a stop, never a failure. A
	 * suspension lifted before that start's link for a holder (a `retry`, the last holder's release followed by a new
	 * hold) drops the stop (D120); the last release alone keeps it (D131).
	 */
	stop(address: Address<K>, context: Context): Promise<void>;
	/**
	 * Clears `address`'s failure and suspension: it starts again now if held (`RouteHandle.retry`). During a start whose
	 * stop it lifts, that start's link serves the holders (the stop queued behind it is dropped), and a child of it that
	 * dies before its link is followed by a new start (D120).
	 */
	retry(address: Address<K>, context: Context): Promise<void>;
	/** A rollout step shipping the kind's current set to every worker, one result per worker (§4). */
	step(name: string): RolloutStep;
	/**
	 * Cancels starts, stops every worker, then removes the worker base's files once every worker exited (also when
	 * `context` ends the wait first); new starts reject `released/closed`.
	 */
	close(context: Context): Promise<void>;
}

/**
 * Creates the workers component on `host`: it routes `Kind` itself (`host.route`, before `load`). Its worker base is
 * not built yet (`build`).
 */
export function createWorkers<P extends Principal, N extends string, Q extends Params>(
	host: Host<P>,
	Kind: HostKind<N, Q>,
	options: WorkersOptions<P, HostKind<N, Q>>,
	context: Context,
): Workers<HostKind<N, Q>> {
	// Its addresses are `Address<HostKind<N, Q>>`, as the route hands them over.
	const component = new WorkersComponent(options as unknown as WorkersOptions<Principal, HostKind>, context);
	const route = host.route(
		Kind,
		{
			authorize: (principal, address) => {
				// A throw would reach the holder as the hold's failure: the app's error stays private.
				try {
					return options.authorize(principal, address);
				} catch (error) {
					options.onError({ kind: "authorize_failed", address: address.key, error });
					return false;
				}
			},
			// The address is the route's, of `Kind` (the component works on any kind's); the principal is
			// `options.principal`'s, a `P`.
			// The component's own promise, unwrapped: its recovery relies on the route awaiting exactly it (`#recoverAfter`).
			resolve: (address, routing) =>
				component.resolve(address as unknown as Address<HostKind>, routing) as Promise<Resolved<P>>,
			...(options.admit === undefined ? {} : { admit: options.admit }),
		},
		context,
	);
	component.route = route as unknown as RouteHandle<HostKind>;
	return component as unknown as Workers<HostKind<N, Q>>;
}

/**
 * A failure an address keeps until `retry` or a rollout: what the public sees (a fixed message, or the child's redacted
 * `fatal`; decision "Slice 10 fix round, worker errors in public") and when.
 */
type Failure = { readonly error: CrossedError; readonly at: number };

/**
 * Why a child fails when it exits, recorded as it happens: a start that failed, a `fatal`, a lost link. `error` is the
 * full error (`onError` only); `public` what holders and `state` get (a fixed one from the exit when absent).
 */
type Cause = {
	readonly error: unknown;
	readonly public?: CrossedError;
	/** The component ended the child itself (a failed start): its exit is no `worker_exited`. */
	readonly killed?: true;
	/** A running child's link was lost: its address may recover (`#recovers`) instead of failing. */
	readonly lost?: true;
};

/** How a child's reloads end once it is gone: stopped cleanly (a stop's exit) or with an error. */
type Ended = { readonly kind: "stopped" } | { readonly kind: "failed"; readonly error: unknown };

/** One worker process of an address, with what its events recorded. */
type Child = {
	readonly process: WorkerProcess;
	status: "starting" | "running" | "stopping";
	/** A stop was asked for: its exit is no crash. */
	stopping: boolean;
	cause: Cause | undefined;
	/** `started`: the app's host listens on its link. */
	readonly started: PromiseWithResolvers<void>;
	/** `ready`: its load report; rejected when it exits before, with its exit's public error. */
	readonly ready: PromiseWithResolvers<CrossedReport>;
	/** Its exit was published (`#left`): its address's next start may go on. */
	readonly gone: PromiseWithResolvers<void>;
	/** Its host's incarnation, from its link's handshake on (`resolve`'s `opened`). */
	incarnation: string | undefined;
	/** Since when it is idle (from `ready`); `undefined` while busy or before `ready`. */
	idleSince: number | undefined;
	/** An idle stop is queued (checked again when it runs). */
	idleStop: boolean;
	/** What it runs, as a rollout's turn decides from it. */
	runs: ChildRuns;
	/** The waiter of its outstanding reload (one at a time: its address's turns). */
	reloaded: ((reply: ReloadReply) => void) | undefined;
	/** Set once its link is gone or it exited: every reload queued behind settles with it. */
	ended: Ended | undefined;
	/** The grace timer of a stop or of a lost link. */
	grace: ReturnType<typeof setTimeout> | undefined;
	/** The lock its start message named; cleared after its exit when it was killed holding it. */
	lock: string | undefined;
};

/**
 * A start queued and not settled, and the stop state the route decides for it (D120, D131): `stopAsked`, set only by a
 * stop whose suspension the route holds, makes its child's end before its link that stop, never a failure (the route
 * agrees: still suspended, the rejection served nobody; lifted, the address resolves again or goes); `refused` that the
 * route did not take its link. `child`: the one it forked, once it did.
 */
type Starting = {
	readonly started: Promise<Resolved<Principal>>;
	/**
	 * The set it loads when a rollout recovered its address: that rollout's (its retried entry reports this start's
	 * load, D150); otherwise read when it forks, the newest then.
	 */
	readonly scripts: readonly PluginScript[] | undefined;
	stopAsked: boolean;
	refused: boolean;
	child: Child | undefined;
};

/**
 * What a child runs: `reading` from its fork until its start read its set (the read may hold an older set than a
 * rollout's in flight); then `starting`, its start message's set as a decision reads it: each script's digest by plugin
 * and each failed build (by identity), never the builds' sources (D144: a rollout decides a starting worker from it,
 * never waiting for `ready`); from `ready` on `said`, what it last said (`ready`, `reloaded`, `reload_failed`).
 */
type ChildRuns =
	| { readonly kind: "reading" }
	| { readonly kind: "starting"; readonly digests: Runs; readonly failed: ReadonlySet<FailedBuild> }
	| { readonly kind: "said"; readonly runs: Runs };

/** A plugin's build that failed (no digest: compared by identity). */
type FailedBuild = Extract<BuiltFacet, { readonly kind: "failed" }>;

/** A forked child's runs until its start read its set. */
const READING: ChildRuns = { kind: "reading" };

/** One address: its operations in a queue, its child, its failure. Kept while it has any of them. */
type Routed = {
	readonly address: Address<HostKind>;
	queue: Promise<void>;
	/**
	 * Its rollouts' turns, in the order they arrived, whatever its start's phase (one reload outstanding at a time);
	 * settles to nothing (a report kept as its value would stay alive).
	 */
	turns: Promise<void>;
	pending: number;
	child: Child | undefined;
	failure: Failure | undefined;
	starting: Starting | undefined;
	/** Set only while a rollout recovers it (`RouteHandle.recover`): the set the start that recovery queues loads. */
	recovering: readonly PluginScript[] | undefined;
	/**
	 * The promise the route awaits for its running resolve (a start's, or the rejection of a failed address), until it
	 * settled: the route ignores a recovery meanwhile.
	 */
	resolving: Promise<Resolved<Principal>> | undefined;
	/** When it last recovered from a lost link (`#recovers`). */
	recovered: number | undefined;
};

/** What a start may take from the app's start hook until `started` (the hook, fork, lock, connect): 60 s. */
const START_TIMEOUT = 60_000;

/** How long a stopping worker (or one whose link is gone) gets before its tree is killed: 5 s. */
const GRACE = 5_000;

/** How often idle workers are looked for: every second. */
const IDLE_CHECK = 1_000;

/** How long a worker idles before it is stopped unless `idleMs` says otherwise: 5 minutes. */
const IDLE_MS = 5 * 60_000;

/** How long after a recovered lost link another one fails the address: 1 minute. */
const RECOVERY_WINDOW = 60_000;

/** The public error of a start that failed. */
const START_FAILED: CrossedError = { message: "worker failed to start", code: "unavailable" };

/** How the worker base's build ended: its handle, or esbuild's failure. */
type Base =
	| { readonly kind: "built"; readonly base: WorkerBase }
	| { readonly kind: "failed"; readonly error: unknown };

/** `base` as callers see it. */
function builtOf(base: Base): WorkersBuilt {
	return base.kind === "built" ? { kind: "built", inputs: base.base.inputs } : base;
}

/** What settles a reload's waiter: the worker's answer, or its link's loss (`#ended`, the reason as the error). */
type ReloadReply =
	| { readonly kind: "reloaded"; readonly report: CrossedReport }
	| { readonly kind: "reload_failed"; readonly error: CrossedError };

/** The link type a route's `resolve` returns. */
type Link = WorkerProcess["link"];

/** What the component's `resolve` gives the route: the worker's link, who it is, and where its incarnation goes. */
type Resolved<P extends Principal> = {
	readonly link: Link;
	readonly principal: P;
	readonly trusted: true;
	readonly opened: (incarnation: string) => void;
	readonly refused: () => void;
};

class WorkersComponent implements Workers<HostKind> {
	/** Set by `createWorkers` once the route exists. */
	route!: RouteHandle<HostKind>;
	readonly state: Watchable<Readonly<Record<string, WorkerState>>>;
	readonly #state: WorkersState;
	readonly #options: WorkersOptions<Principal, HostKind>;
	/** The server host's store, if it has one: `openStore`'s, the one maker of a `Store`. */
	readonly #store: ChordStore | undefined;
	/** What every fork's environment adds to the server's: the app's `env`, the compile cache's directory. */
	readonly #environment: Readonly<Record<string, string>> | undefined;
	/** The worker base's build, started once; its outcome once it ended. */
	#building: Promise<Base> | undefined;
	#base: Base | undefined;
	readonly #addresses = new Map<string, Routed>();
	/** Aborted at `close`: starts waiting in the app's `start` or for `started` end. */
	readonly #closing = new AbortController();
	/** `#closing`'s signal as a context: what a start's waits are bounded by. */
	readonly #closingContext = withAbortSignal(this.#closing.signal, BACKGROUND_CONTEXT);
	/** Whether the route's context closes it already (its first `resolve` attached that). */
	#routing = false;
	#idleTimer: ReturnType<typeof setInterval> | undefined;

	constructor(options: WorkersOptions<Principal, HostKind>, context: Context) {
		this.#options = options;
		this.#store = options.store as ChordStore | undefined;
		const { compileCache, env } = options;
		this.#environment = compileCache === undefined ? env : { NODE_COMPILE_CACHE: compileCache, ...env };
		this.#state = new WorkersState(this.#addresses, new Batch((error) => options.onError(error), undefined));
		// Its value is a `Record<string, WorkerState>`.
		this.state = this.#state as unknown as Watchable<Readonly<Record<string, WorkerState>>>;
		this.#closeWith(context);
	}

	build(): Promise<WorkersBuilt> {
		return this.#built().then(builtOf);
	}

	get built(): WorkersBuilt | undefined {
		return this.#base === undefined ? undefined : builtOf(this.#base);
	}

	/** The worker base's build, started once. */
	#built(): Promise<Base> {
		const { entry, execArgv = [], baseDir } = this.#options;
		this.#building ??= buildWorkerBase(entry, execArgv, baseDir)
			.then(
				// Nothing is written until a fork (`file()`): a build that ends after the close touches no file.
				(base): Base => ({ kind: "built", base }),
				(error: unknown): Base => ({ kind: "failed", error }),
			)
			.then((outcome) => {
				this.#base = outcome;
				return outcome;
			});
		return this.#building;
	}

	/**
	 * The route's `resolve`: a failed address rejects at once with its (public) failure, nothing forks; otherwise a
	 * start, after the previous child's exit.
	 */
	resolve(address: Address<HostKind>, routing: Context): Promise<Resolved<Principal>> {
		if (!this.#routing) {
			this.#routing = true;
			this.#closeWith(routing);
		}
		const routed = this.#routed(address);
		if (routed.failure !== undefined) return this.#resolving(routed, Promise.reject(uncrossed(routed.failure.error)));
		if (this.#closing.signal.aborted) return Promise.reject(closed());
		// The queued start runs after this assignment: it reads its own record.
		const starting: Starting = {
			started: this.#enqueue(routed, () => this.#start(routed, starting, routing)),
			scripts: routed.recovering,
			stopAsked: false,
			refused: false,
			child: undefined,
		};
		routed.starting = starting;
		void starting.started.then(
			() => this.#settled(routed, starting),
			() => this.#settled(routed, starting),
		);
		return this.#resolving(routed, starting.started);
	}

	/**
	 * `resolved`, the promise the route awaits for `routed` (a start's, or a failed address's rejection), kept as
	 * `routed.resolving` until it settled: a recovery waits for it (`#recoverAfter`).
	 */
	#resolving(routed: Routed, resolved: Promise<Resolved<Principal>>): Promise<Resolved<Principal>> {
		routed.resolving = resolved;
		const settled = (): void => {
			if (routed.resolving === resolved) routed.resolving = undefined;
		};
		void resolved.then(settled, settled);
		return resolved;
	}

	async stop(address: Address<HostKind>, context: Context): Promise<void> {
		const suspended = this.route.suspend(address);
		const routed = this.#addresses.get(address.key);
		if (routed === undefined) return;
		// Only a suspension the route holds marks the start under way (the route then decides its outcome); a stop of an
		// address nobody holds stops, at its turn, whatever child that start leaves (D131).
		const marked = suspended ? routed.starting : undefined;
		if (marked !== undefined) {
			marked.stopAsked = true;
			if (marked.child !== undefined) marked.child.stopping = true;
		}
		await awaitWithContext(
			this.#enqueue(routed, () => (marked === undefined ? this.#stop(routed) : this.#stopMarked(routed, marked))),
			context,
		);
	}

	async retry(address: Address<HostKind>, _context: Context): Promise<void> {
		const routed = this.#addresses.get(address.key);
		if (routed !== undefined) {
			routed.failure = undefined;
			this.#state.refresh();
			this.#forget(routed);
		}
		this.route.retry(address);
	}

	step(name: string): RolloutStep {
		return { name, kinds: [this.#options.kind], reload: (_built, context) => this.#rollout(context) };
	}

	async close(context: Context): Promise<void> {
		if (!this.#closing.signal.aborted) this.#closing.abort(closed());
		clearInterval(this.#idleTimer);
		this.#idleTimer = undefined;
		// Each stop, then what its exit queued (the clear of a killed child's lock file).
		const stops = [...this.#addresses.values()].map((routed) =>
			this.#enqueue(routed, () => this.#stop(routed)).then(() => routed.queue),
		);
		// The base's files stay until every child exited or was killed (a stopping worker's closers may import a lazy
		// chunk), also when `context` ends the wait first: nothing forks once closing, and only files this component
		// wrote go. The kit releases the data directory's lock only after this close resolved.
		const exited = Promise.all(stops).then(() => {
			if (this.#base?.kind === "built") this.#base.base.remove();
		});
		await awaitWithContext(exited, context);
	}

	/** `context`'s abort closes the component (the route's is aborted when the host closes). */
	#closeWith(context: Context): void {
		const signal = context.abortSignal;
		if (signal === undefined || signal.aborted) return;
		signal.addEventListener("abort", () => void this.close(BACKGROUND_CONTEXT).catch(() => {}), { once: true });
	}

	/** The record of `address`, made by its first use. */
	#routed(address: Address<HostKind>): Routed {
		let routed = this.#addresses.get(address.key);
		if (routed === undefined) {
			routed = {
				address,
				queue: Promise.resolve(),
				turns: Promise.resolve(),
				pending: 0,
				child: undefined,
				failure: undefined,
				starting: undefined,
				recovering: undefined,
				resolving: undefined,
				recovered: undefined,
			};
			this.#addresses.set(address.key, routed);
		}
		return routed;
	}

	/** Runs `operation` after the address's earlier ones. */
	#enqueue<T>(routed: Routed, operation: () => Promise<T>): Promise<T> {
		routed.pending++;
		const run = routed.queue.then(operation);
		routed.queue = run.then(
			() => this.#done(routed),
			() => this.#done(routed),
		);
		return run;
	}

	/** An operation ended. */
	#done(routed: Routed): void {
		routed.pending--;
		this.#forget(routed);
	}

	/** A start settled: no longer starting. */
	#settled(routed: Routed, starting: Starting): void {
		if (routed.starting === starting) routed.starting = undefined;
	}

	/** Forgets an address with no operation, no child and no failure. */
	#forget(routed: Routed): void {
		if (routed.pending === 0 && routed.child === undefined && routed.failure === undefined) {
			this.#addresses.delete(routed.address.key);
		}
	}

	/**
	 * A start: after the previous child's exit and the worker base's build, the app's start data, the fork, the start
	 * message with its set, then `started`, all within one start timer (decision "One start timer covers the app's
	 * start hook"). Its failure fails the address; `close` ends it at any of its waits (an app's `start` that ignores
	 * its signal too), a forked child is stopped.
	 */
	async #start(routed: Routed, starting: Starting, routing: Context): Promise<Resolved<Principal>> {
		const { address } = routed;
		// After the previous child's exit was published (its link closes before, which may have asked for this start):
		// a crash recorded meanwhile rejects this start.
		await routed.child?.gone.promise;
		const crashed = routed.failure;
		if (crashed !== undefined) throw uncrossed(crashed.error);
		if (this.#closing.signal.aborted) throw closed();
		// The kind's worker base: a start waits for its build, and fails while it failed.
		const base = await awaitWithContext(this.#built(), this.#closingContext).catch(() => {
			// `#built` never rejects: the close ended the wait.
			throw closed();
		});
		if (this.#closing.signal.aborted) throw closed();
		if (base.kind === "failed") throw this.#fail(routed, { error: base.error, public: START_FAILED }, undefined);
		// The start's own work from here, under one signal: the close or the start timer ends whichever wait it is in (the
		// app's start hook, the set's read, the lock's clear, `started`), and the start fails with the timer's error.
		const expired = new AbortController();
		const timer = setTimeout(
			() => expired.abort(new Error(`worker ${address.key}: did not start within ${START_TIMEOUT / 1000} s`)),
			START_TIMEOUT,
		);
		const signal = AbortSignal.any([this.#closing.signal, expired.signal]);
		try {
			const data = await this.#startData(routed, routing, signal);
			// Checked in the same synchronous step as the fork, which writes the base's files (`file()`): never after the
			// close (the kit releases the data directory's lock after it; a later start owns `baseDir` then).
			if (this.#closing.signal.aborted) throw closed();
			let child: Child;
			try {
				child = this.#fork(routed, starting, base.base);
			} catch (error) {
				throw this.#fail(routed, { error, public: START_FAILED }, undefined);
			}
			return await this.#connect(routed, starting, child, data, routing, signal);
		} finally {
			clearTimeout(timer);
		}
	}

	/**
	 * The app's start data for `routed`'s worker, ended by `signal` (the close, or the start timer, whose error fails the
	 * start).
	 */
	async #startData(routed: Routed, routing: Context, signal: AbortSignal): Promise<JsonValue> {
		try {
			const data = Promise.resolve(this.#options.start(routed.address, withAbortSignal(signal, routing)));
			return await awaitWithContext(data, withAbortSignal(signal, BACKGROUND_CONTEXT));
		} catch (error) {
			if (this.#closing.signal.aborted) throw closed();
			throw this.#fail(routed, { error, public: START_FAILED }, undefined);
		}
	}

	/**
	 * The forked `child`'s start: its set (the recovering rollout's, else the newest), the lock's clear, the start
	 * message, then `started`. Every app hook in here throws privately (`worker_failed`); holders and `state` get the
	 * fixed public message (Astra's recheck R3: `principal` threw through to a guest).
	 */
	async #connect(
		routed: Routed,
		starting: Starting,
		child: Child,
		data: JsonValue,
		routing: Context,
		signal: AbortSignal,
	): Promise<Resolved<Principal>> {
		const { address } = routed;
		const context = withAbortSignal(signal, routing);
		try {
			const scripts = starting.scripts ?? (await this.#options.plugins.scripts(this.#options.kind, context));
			child.runs = startingOf(scripts);
			const lock = this.#options.lock(address);
			// A worker killed without its exit hooks (SIGKILL), maybe by an earlier server, left its socket file, which fails
			// its successors closed. The component is the one clearer of its addresses' locks, in the address's queue: one
			// clear at a time (decision "Stale lock files are cleared by the starter"). A live holder (an old worker still
			// exiting) is kept and waited for.
			await clearStaleLock(lock, context);
			child.lock = lock;
			child.process.send({ kind: "start", address, start: data, scripts, lock });
			await awaitWithContext(child.started.promise, withAbortSignal(signal, BACKGROUND_CONTEXT));
			return {
				link: child.process.link,
				principal: this.#options.principal(address),
				trusted: true,
				opened: (incarnation) => this.#opened(routed, child, incarnation),
				// The route did not take the link: the stop queued behind this start stops its child.
				refused: () => {
					starting.refused = true;
				},
			};
		} catch (error) {
			// Closing is a stop (no failure); anything else fails the start.
			if (this.#closing.signal.aborted) child.stopping = true;
			else child.cause ??= { error, public: START_FAILED, killed: true };
			child.process.kill();
			await child.gone.promise;
			if (this.#closing.signal.aborted) throw closed();
			throw uncrossed(routed.failure?.error ?? START_FAILED);
		}
	}

	/** Forks the address's worker and records its events on it as they happen. */
	#fork(routed: Routed, starting: Starting, base: WorkerBase): Child {
		const { address } = routed;
		const onOutput = this.#options.onOutput;
		let child!: Child;
		const process = new WorkerProcess(
			{
				entry: base.file(),
				// No `--enable-source-maps`: Node would parse the base's whole map at the first stack made text (Chord makes a
				// kept error's stack text at once), a p2 session worker's about 1M positions, 50 MiB of its heap for its
				// life. Stacks name the bundle's files and functions; its source maps lie beside them (an app passes the
				// flag in `execArgv` to have Node map them, at that cost).
				execArgv: this.#options.execArgv ?? [],
				...(this.#environment === undefined ? {} : { env: this.#environment }),
				...(onOutput === undefined ? {} : { onOutput: (stream, chunk) => onOutput(address, stream, chunk) }),
			},
			{
				control: (message) => this.#control(routed, child, message),
				linkLost: () => this.#linkLost(child),
				linkClosed: () => this.#linkClosed(child),
				exited: (exit) => this.#exited(routed, child, exit),
			},
		);
		child = {
			process,
			status: "starting",
			// A stop asked while its start ran (before this fork): the child's end is that stop.
			stopping: starting.stopAsked,
			cause: undefined,
			started: Promise.withResolvers(),
			ready: Promise.withResolvers(),
			gone: Promise.withResolvers(),
			incarnation: undefined,
			idleSince: undefined,
			idleStop: false,
			runs: READING,
			reloaded: undefined,
			ended: undefined,
			grace: undefined,
			lock: undefined,
		};
		// Nobody may wait for them.
		child.started.promise.catch(() => {});
		child.ready.promise.catch(() => {});
		starting.child = child;
		routed.child = child;
		this.#state.refresh();
		this.#watchIdle();
		return child;
	}

	/**
	 * `child`'s link completed its handshake with its host's `incarnation`: in `state` before anything else that host
	 * sent is handled, so a handler of its first call finds its `ctx.incarnation` there.
	 */
	#opened(routed: Routed, child: Child, incarnation: string): void {
		child.incarnation = incarnation;
		if (routed.child === child) this.#state.refresh();
	}

	/** A control message of `child`. */
	#control(routed: Routed, child: Child, message: FromWorker): void {
		switch (message.kind) {
			case "started":
				child.started.resolve();
				return;
			case "ready":
				child.status = "running";
				child.idleSince = message.idle ? Date.now() : undefined;
				child.runs = { kind: "said", runs: message.runs };
				child.ready.resolve(message.report);
				if (routed.child === child) this.#state.refresh();
				return;
			case "idle":
				child.idleSince = message.idle ? (child.idleSince ?? Date.now()) : undefined;
				return;
			case "fatal":
				// Redacted by the child's `redact`: public as it is.
				child.cause ??= { error: uncrossed(message.error), public: message.error };
				child.started.reject(uncrossed(message.error));
				child.process.kill();
				return;
			case "reloaded":
			case "reload_failed":
				child.runs = { kind: "said", runs: message.runs };
				child.reloaded?.(message);
		}
	}

	/** This side closed `child`'s link (the heartbeat, a protocol error): its child is stopped, its exit a lost link. */
	#linkLost(child: Child): void {
		this.#ended(child);
		if (child.stopping) return;
		child.cause ??= lostLink(child);
		this.#shutdown(child);
		this.#state.refresh();
	}

	/**
	 * The child's side closed its link (it is exiting, or it closed its IPC and lives on): its reloads end; one that does
	 * not exit within the grace is killed, its exit a lost link unless a stop was asked by then (read when the grace
	 * ends: a stop asked after the close is that stop too). A stop's own grace stays; a stop asked during its start has
	 * sent no `shutdown` yet and armed none.
	 */
	#linkClosed(child: Child): void {
		this.#ended(child);
		if (child.grace !== undefined) return;
		child.grace = setTimeout(() => {
			if (!child.stopping) child.cause ??= lostLink(child);
			child.process.kill();
		}, GRACE);
	}

	/**
	 * `child` exited, its link closed before this was told (`WorkerProcess`): what it sent and was not handled yet is
	 * dropped and the calls it made are aborted, so a transaction of theirs not yet at its commit is refused. Its
	 * waiters end now; its exit is published (`#left`) once the commits queued in the server's store before now
	 * settled (the only changes of its calls that can still land: a queued commit ignores its caller's abort). Until
	 * then `state` still shows it, and its address's next start waits (`gone`).
	 */
	#exited(routed: Routed, child: Child, exit: Exit): void {
		clearTimeout(child.grace);
		// Read now: what its events recorded up to its exit.
		const clean = child.stopping && child.cause === undefined;
		const cause: Cause = child.cause ?? { error: exitError(routed.address, exit, child) };
		const shown = cause.public ?? publicExit(exit, child);
		const failure = clean ? undefined : { ...cause, public: shown };
		child.started.reject(uncrossed(shown));
		child.ready.reject(uncrossed(shown));
		this.#ended(child);
		const lock = child.lock;
		// A child a signal ended (SIGKILL) ran no exit hooks: its socket file would stay until the address's next start.
		// Cleared in the queue, like a start's clear; a failure here is the next start's to report (it clears again).
		if (lock !== undefined && exit.signal !== null) {
			void this.#enqueue(routed, () => clearStaleLock(lock, BACKGROUND_CONTEXT)).catch(() => {});
		}
		// `settled` never rejects.
		void (this.#store?.settled() ?? Promise.resolve()).then(() => {
			this.#left(routed, child, exit, failure);
			child.gone.resolve();
		});
	}

	/**
	 * Publishes `child`'s exit: a stop's exit (no `failure`) forgets it, as does a lost link the address recovers from
	 * (`worker_link_lost`: its holders' route resolves again, a start after this); any other is a crash that fails the
	 * address (`worker_exited` and `worker_failed` once, the full error and stderr tail for the app's logs only), except
	 * once the component closes.
	 */
	#left(
		routed: Routed,
		child: Child,
		exit: Exit,
		failure: (Cause & { readonly public: CrossedError }) | undefined,
	): void {
		if (routed.child !== child) return;
		routed.child = undefined;
		if (failure !== undefined && !this.#closing.signal.aborted) {
			if (failure.lost === true && this.#recovers(routed)) {
				this.#options.onError({ kind: "worker_link_lost", address: routed.address.key, error: failure.error });
			} else {
				const { code, signal } = exit;
				// A failed start's kill is the component's own act (Opus's second recheck): only `worker_failed`.
				if (failure.killed !== true) {
					this.#options.onError({ kind: "worker_exited", address: routed.address.key, code, signal });
				}
				this.#fail(routed, failure, child.process.stderrTail);
			}
		}
		this.#state.refresh();
		this.#forget(routed);
	}

	/**
	 * Whether `routed` recovers from its running child's lost link, recorded when it does: not within a minute of the
	 * last recovery, so a worker that loses every link fails instead of restarting in a loop.
	 */
	#recovers(routed: Routed): boolean {
		const now = Date.now();
		if (routed.recovered !== undefined && now - routed.recovered < RECOVERY_WINDOW) return false;
		routed.recovered = now;
		return true;
	}

	/**
	 * `child`'s link is gone or it exited (the first of these): its outstanding reload and every one queued behind it
	 * settle, `stopped` when a stop asked for it, else failed.
	 */
	#ended(child: Child): void {
		if (child.ended !== undefined) return;
		child.ended =
			child.stopping && child.cause === undefined
				? { kind: "stopped" }
				: { kind: "failed", error: new ChordError({ code: "unavailable", message: "worker: its link is gone" }) };
		child.reloaded?.({ kind: "reload_failed", error: { message: "worker: its link is gone" } });
	}

	/**
	 * Fails `routed` with `cause` (`worker_failed` once, with the full error and `stderrTail`); returns the public error
	 * a start rejects with.
	 */
	#fail(routed: Routed, cause: Cause & { readonly public: CrossedError }, stderrTail: string | undefined): Error {
		routed.failure = { error: cause.public, at: Date.now() };
		this.#options.onError({
			kind: "worker_failed",
			address: routed.address.key,
			error: cause.error,
			...(stderrTail === undefined ? {} : { stderrTail }),
		});
		this.#state.refresh();
		return uncrossed(cause.public);
	}

	/**
	 * A stop whose suspension marked `starting`, at its turn (after the start settled and the route answered it). A
	 * refused link: the stop. Otherwise the route took the link because the suspension was lifted for a start (a
	 * `retry`, the last holder's release followed by a new hold), or the start ended before its link (nothing is left
	 * to stop): the stop is dropped and the mark cleared, so the child's later end counts as what it is (D120, D131).
	 */
	async #stopMarked(routed: Routed, starting: Starting): Promise<void> {
		if (starting.refused) {
			await this.#stop(routed);
			return;
		}
		// The start settled: only its child still reads the mark.
		if (starting.child !== undefined) starting.child.stopping = false;
	}

	/** A stop: `shutdown`, the grace, then the tree killed; resolves once its exit was published. */
	async #stop(routed: Routed): Promise<void> {
		const child = routed.child;
		if (child === undefined) return;
		child.stopping = true;
		this.#shutdown(child);
		this.#state.refresh();
		await child.gone.promise;
	}

	/** Asks `child` to shut down and kills its tree after the grace. */
	#shutdown(child: Child): void {
		child.status = "stopping";
		child.process.send({ kind: "shutdown" });
		clearTimeout(child.grace);
		child.grace = setTimeout(() => child.process.kill(), GRACE);
	}

	/** Starts the idle check (every second) while any worker exists. */
	#watchIdle(): void {
		if (this.#idleTimer !== undefined) return;
		this.#idleTimer = setInterval(() => this.#checkIdle(), IDLE_CHECK);
		this.#idleTimer.unref();
	}

	/** Queues a stop for every worker idle since `idleMs()`; stops checking once no worker is left. */
	#checkIdle(): void {
		const idleMs = this.#idleMs();
		const now = Date.now();
		let workers = 0;
		for (const routed of this.#addresses.values()) {
			const child = routed.child;
			if (child === undefined) continue;
			workers++;
			if (child.idleStop || child.status !== "running") continue;
			if (child.idleSince === undefined || now - child.idleSince < idleMs) continue;
			child.idleStop = true;
			void this.#enqueue(routed, () => this.#idleStop(routed, child));
		}
		if (workers === 0) {
			clearInterval(this.#idleTimer);
			this.#idleTimer = undefined;
		}
	}

	/** An idle stop when it runs: only if `child` is still the address's and still idle (a hold may have come since). */
	async #idleStop(routed: Routed, child: Child): Promise<void> {
		child.idleStop = false;
		if (routed.child !== child || child.idleSince === undefined) return;
		if (Date.now() - child.idleSince < this.#idleMs()) return;
		await this.#stop(routed);
	}

	/** How long a worker idles before it is stopped. */
	#idleMs(): number {
		return this.#options.idleMs?.() ?? IDLE_MS;
	}

	/**
	 * The rollout step (§4): the set as this rollout applied it, read now (before another rollout changes it); the
	 * failures recorded before it cleared and the held ones recovered (`RouteHandle.recover`: a stopped address stays
	 * suspended; listed once ready or failed, its start loading this rollout's set), a failure whose resolve still unwinds
	 * once that resolve settled; the set shipped, in parallel, to every other worker that does not run it, decided at its
	 * address's turn, reserved now (listed only when shipped). `context`'s abort ends only this wait: the entries still
	 * waiting are listed with its error.
	 */
	async #rollout(context: Context): Promise<{ readonly hosts: readonly RolloutHost[] }> {
		const { kind, plugins } = this.#options;
		const scripts = plugins.current(kind) ?? (await plugins.scripts(kind, context));
		const entries: { readonly host: string; readonly entry: Promise<RolloutHost | undefined> }[] = [];
		const recovered = new Set<Routed>();
		for (const routed of [...this.#addresses.values()]) {
			if (routed.failure === undefined) continue;
			recovered.add(routed);
			const host = routed.address.key;
			// A resolve still unwinds (the start that recorded the failure, or a new hold's rejection of the failed address):
			// the route ignores a recovery until it settled that rejection.
			const resolving = routed.resolving;
			const entry =
				resolving === undefined ? this.#recover(routed, scripts) : this.#recoverAfter(routed, resolving, scripts);
			if (entry !== undefined) entries.push({ host, entry });
		}
		for (const routed of this.#addresses.values()) {
			if (recovered.has(routed)) continue;
			const target = targetOf(routed);
			if (target === undefined) continue;
			entries.push({ host: routed.address.key, entry: this.#turn(routed, target, scripts) });
		}
		const hosts = await Promise.all(entries.map(({ host, entry }) => bounded(host, entry, context)));
		return { hosts: hosts.filter((host) => host !== undefined) };
	}

	/**
	 * Clears `routed`'s failure and recovers it: the start the route resolves in this call loads `scripts` (D150), and
	 * its entry is that start's load; nothing when nobody holds it (the address goes).
	 */
	#recover(routed: Routed, scripts: readonly PluginScript[]): Promise<RolloutHost> | undefined {
		routed.failure = undefined;
		this.#state.refresh();
		routed.recovering = scripts;
		this.route.recover(routed.address);
		routed.recovering = undefined;
		const starting = routed.starting;
		if (starting !== undefined) return this.#retried(routed, starting.started);
		this.#forget(routed);
		return undefined;
	}

	/**
	 * `#recover` once `resolving`, the promise the route awaits for `routed`'s running resolve, settled; a turn of its
	 * own when another rollout recovered it meanwhile. The callbacks are registered on that promise after the route's own
	 * wait for it (its resolve's `await` of the very promise `resolve` returned: `createWorkers` passes it through
	 * unwrapped): the route settles the rejection in that reaction, with no await before it, so they run once its
	 * `recover` resolves again (tests pin it).
	 */
	#recoverAfter(
		routed: Routed,
		resolving: Promise<Resolved<Principal>>,
		scripts: readonly PluginScript[],
	): Promise<RolloutHost | undefined> {
		const settled = (): Promise<RolloutHost | undefined> | undefined => {
			if (routed.failure !== undefined) return this.#recover(routed, scripts);
			const target = targetOf(routed);
			return target === undefined ? undefined : this.#turn(routed, target, scripts);
		};
		return resolving.then(settled, settled);
	}

	/** A retried address's entry: its start's load report once ready, or its error. */
	async #retried(routed: Routed, started: Promise<unknown>): Promise<RolloutHost> {
		const host = routed.address.key;
		try {
			await started;
			const child = routed.child;
			if (child === undefined) throw new Error("worker: exited");
			return { kind: "reloaded", host, report: uncrossedReport(await child.ready.promise) };
		} catch (error) {
			return { kind: "failed", host, error };
		}
	}

	/** Reserves `routed`'s next turn for `target`, where `#decide` ships `scripts` or not. */
	#turn(routed: Routed, target: Target, scripts: readonly PluginScript[]): Promise<RolloutHost | undefined> {
		const turn = routed.turns.then(() => this.#decide(routed.address.key, target, scripts));
		routed.turns = turn.then(
			() => {},
			() => {},
		);
		return turn;
	}

	/**
	 * At its turn: nothing when the child runs `scripts` already, else ships them and settles on `reloaded`, its link's
	 * loss or its exit. A recovered start is waited for until it started (its child then decides), a child that has
	 * not recorded its start's set until `started` (the read may hold an older set), both within the start timer (D151).
	 * Decided from what the child runs (`ChildRuns`): from `ready` on what it said, so a set it runs only in part (a
	 * plugin that failed at a reload, or at its start) ships again, and a failed build ships every time; before `ready`
	 * its start message's set (digests, failed builds), never waiting for `ready` (D144), so an unchanged set ships
	 * nothing, a failed build of it too.
	 */
	async #decide(host: string, target: Target, scripts: readonly PluginScript[]): Promise<RolloutHost | undefined> {
		let child: Child;
		if (target.kind === "start") {
			try {
				await target.starting.started;
			} catch (error) {
				return { kind: "failed", host, error };
			}
			// A start resolves only after its fork, which set `child`.
			child = target.starting.child as Child;
		} else child = target.child;
		if (child.runs.kind === "reading") {
			try {
				// The start message, sent once its set is recorded, comes before `started`.
				await child.started.promise;
			} catch (error) {
				if (child.ended === undefined) return { kind: "failed", host, error };
			}
		}
		if (child.ended !== undefined) return endedEntry(host, child.ended);
		if (runsSet(child.runs, scripts)) return undefined;
		return this.#ship(host, child, scripts);
	}

	/** Ships `scripts` to `child`: settles on `reloaded`, `reload_failed`, its link's loss or its exit. */
	#ship(host: string, child: Child, scripts: readonly PluginScript[]): Promise<RolloutHost> {
		return new Promise((resolve) => {
			child.reloaded = (reply) => {
				child.reloaded = undefined;
				if (reply.kind === "reloaded") {
					resolve({ kind: "reloaded", host, report: uncrossedReport(reply.report) });
				} else if (child.ended !== undefined) {
					resolve(endedEntry(host, child.ended));
				} else {
					resolve({ kind: "failed", host, error: uncrossed(reply.error) });
				}
			};
			child.process.send({ kind: "reload", scripts });
		});
	}
}

/** What a rollout's turn decides for: a child that is not stopping, or another rollout's recovered start (D150). */
type Target =
	| { readonly kind: "child"; readonly child: Child }
	| { readonly kind: "start"; readonly starting: Starting };

/**
 * What a rollout reserves a turn for at `routed`: its child unless it is stopping; before a fork, only a start a
 * rollout recovered (it loads that rollout's set); any other start before its fork reads the newest set when it forks,
 * which has this rollout's.
 */
function targetOf(routed: Routed): Target | undefined {
	const { child, starting } = routed;
	if (child !== undefined) return child.status === "stopping" ? undefined : { kind: "child", child };
	return starting?.scripts === undefined ? undefined : { kind: "start", starting };
}

/** The entry of a turn whose child is gone: stopped cleanly, or failed. */
function endedEntry(host: string, ended: Ended): RolloutHost {
	return ended.kind === "stopped" ? { kind: "stopped", host } : { kind: "failed", host, error: ended.error };
}

/** What new starts reject with once the component closes. */
function closed(): ChordError {
	return new ChordError({ code: "released", reason: "closed", message: "workers: closed" });
}

/** The public error of a running worker's lost link that fails its address (a second one within the window). */
const LINK_LOST: CrossedError = { message: "worker lost its link", code: "unavailable" };

/**
 * The cause of `child`'s lost link (the heartbeat, a protocol error, its own close of its link) while it lives: after
 * `ready`, one its address may recover from; before it, a failed start, its public error taken now (a shutdown that
 * follows makes it `stopping`, whose exit would read as the shutdown's own).
 */
function lostLink(child: Child): Cause {
	const error = new Error("worker: link lost");
	return child.status === "running" ? { error, public: LINK_LOST, lost: true } : { error, public: START_FAILED };
}

/** The full error of an exit nobody asked for (the app's logs). */
function exitError(address: Address, { code, signal }: Exit, child: Child): Error {
	const how = signal === null ? `code ${code}` : `signal ${signal}`;
	const when = child.status === "starting" ? "exited before it was ready" : "exited";
	return new ChordError({ code: "unavailable", message: `worker ${address.key}: ${when} (${how})` });
}

/** The public error of an exit: a start that failed, or the exit's code or signal. */
function publicExit({ code, signal }: Exit, child: Child): CrossedError {
	if (child.status === "starting") return START_FAILED;
	return { message: `worker exited (${signal ?? `code ${code}`})`, code: "unavailable" };
}

/** What a child started with `scripts` runs as a decision reads it: the scripts' digests, the failed builds. */
function startingOf(scripts: readonly PluginScript[]): ChildRuns {
	const digests = new Map<string, string>();
	const failed = new Set<FailedBuild>();
	for (const { plugin, built } of scripts) {
		if (built.kind === "script") digests.set(plugin.name, built.digest);
		else failed.add(built);
	}
	return { kind: "starting", digests, failed };
}

/**
 * Whether a child that runs `runs` runs exactly `scripts`; a child still reading its set runs nothing (unreachable from
 * `#decide`, which waits for its `started` first).
 */
function runsSet(runs: ChildRuns, scripts: readonly PluginScript[]): boolean {
	if (runs.kind === "said") return runsAll(runs.runs, scripts);
	return runs.kind === "starting" && sameStart(runs.digests, runs.failed, scripts);
}

/**
 * Whether a start message's set (its scripts' `digests`, its `failed` builds) is `scripts`: the same plugins, each
 * script at its digest, each failed build the same build (an unchanged plugin keeps its build in the plugins
 * component's set; a new failing build is a change).
 */
function sameStart(digests: Runs, failed: ReadonlySet<FailedBuild>, scripts: readonly PluginScript[]): boolean {
	return (
		digests.size + failed.size === scripts.length &&
		scripts.every(({ plugin, built }) =>
			built.kind === "script" ? digests.get(plugin.name) === built.digest : failed.has(built),
		)
	);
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

/**
 * `entry` (`undefined`: nothing shipped), or `host` listed with the abort's error once `context` aborts first (the entry
 * goes on).
 */
async function bounded(
	host: string,
	entry: Promise<RolloutHost | undefined>,
	context: Context,
): Promise<RolloutHost | undefined> {
	try {
		return await awaitWithContext(entry, context);
	} catch (error) {
		return { kind: "failed", host, error };
	}
}

/** The workers' state: a JSON watchable of every address's `WorkerState`, published once per microtask turn. */
class WorkersState extends Source {
	readonly #addresses: ReadonlyMap<string, Routed>;
	#value: Readonly<Record<string, WorkerState>> | undefined;
	#scheduled = false;

	constructor(addresses: ReadonlyMap<string, Routed>, batch: Batch) {
		super(batch);
		this.#addresses = addresses;
	}

	get value(): JsonValue {
		this.#value ??= stateOf(this.#addresses);
		// Plain JSON: statuses, numbers and crossed errors.
		return this.#value as unknown as JsonValue;
	}

	deliver(context: Context): void {
		const value = this.value;
		this.publish(value, [["r", value]], false, context);
	}

	/** Something changed: published with the turn's other changes while someone watches or derives from it. */
	refresh(): void {
		this.#value = undefined;
		if (this.#scheduled || (!this.watched && this.dependents.size === 0)) return;
		this.#scheduled = true;
		queueMicrotask(() => {
			this.#scheduled = false;
			this.batch.within(() => this.changed(), BACKGROUND_CONTEXT);
		});
	}
}

/** Every address's state: its child's, or its failure; none for an address with neither. */
function stateOf(addresses: ReadonlyMap<string, Routed>): Record<string, WorkerState> {
	const state: Record<string, WorkerState> = {};
	for (const [key, { child, failure }] of addresses) {
		if (failure !== undefined) {
			state[key] = { status: "failed", ...failure };
		} else if (child !== undefined) {
			const { pid, startedAt } = child.process;
			const { status, incarnation } = child;
			state[key] = { status, pid, startedAt, ...(incarnation === undefined ? {} : { incarnation }) };
		}
	}
	return state;
}
