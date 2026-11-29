// Open queries (slice 14 §3.2, §5): a query kept compiled against the store's bindings for as long as someone reads
// it, and the reads of it (a live query's, a list's window). The query compiles once into a plan; when a column set
// it names is bound, moved, dropped or its table becomes ready after a migration, it compiles again, its reads are
// registered for the new plan and its owner is told, which reads again (rows and order may be others everywhere). A
// query that cannot be compiled (a set nobody serves, a column that is not what it was written for) is a failed run
// of each read, not a throw.

import type { Context } from "../context/index.ts";
import type { Batch } from "../state/internal.ts";
import type { Query } from "./query.ts";
import { BETWEEN, Read, type ReadKind, type ReadRun, type ReadSink, type RunAt, type RunSink } from "./read.ts";
import { type Projection, ReadPlan, type ShapeSlot } from "./read-plan.ts";
import { setsOf } from "./reads.ts";
import type { ChordStore, QueuedWork } from "./store.ts";

/** What an open query reads: a query of the table named `table`, and the columns its mapping gets. */
export type QuerySpec = {
	readonly query: Query;
	/** The own table's SQL name. */
	readonly table: string;
	readonly projection: Projection;
	/** Who offers the query (the attempt's table handle): when it retires, the query's reads leave the index. */
	readonly owner: object;
	/** Where the plans of its named query share their shape; none for a window of the owner's own (`self.query`). */
	readonly shapes?: ShapeSlot;
};

/**
 * Who an open query belongs to: told whenever a binding changed and the query was compiled again (its reads are
 * registered for the new plan and none has a result: a commit over their tables runs them; it reads again), and once
 * it closed (by its reader, or because its owner retired). An object, not closures: a shared read is its own.
 */
export type QueryOwner = { rebound(): void; closed?(): void };

/** Where an open query lives: the store whose index its reads are in, and the batch adoptions outside a commit run in. */
export type ReadSite = { readonly store: ChordStore; readonly batch: Batch };

/** A query's plan for the bindings as they are, or why it does not compile. */
type Compiled =
	| { readonly kind: "compiled"; readonly plan: ReadPlan }
	| { readonly kind: "failed"; readonly error: unknown };

const NO_WATCHES: (() => void)[] = [];

/** A query compiled for the bindings as they are, with its open read. */
export class OpenQuery {
	readonly spec: QuerySpec;
	readonly site: ReadSite;
	/** The context its reads run and recompile under. */
	readonly context: Context;
	readonly #shape: "rows" | "count";
	readonly #owner: QueryOwner;
	/** Its open read: a query has one (a live query's range, a count, a list's window). */
	#read: OpenRead | undefined;
	/** The releases of its binding watches; `undefined` once closed. */
	#watches: (() => void)[] | undefined;
	#compiled: Compiled;

	/** `owner` is told when the query is compiled again and when it closed; its reads run under `context`. */
	constructor(site: ReadSite, spec: QuerySpec, shape: "rows" | "count", owner: QueryOwner, context: Context) {
		this.site = site;
		this.spec = spec;
		this.context = context;
		this.#shape = shape;
		this.#owner = owner;
		const reads = site.store.reads;
		const sets = setsOf(spec.query);
		// No set besides its own table (most queries): the shared empty list, none made per query.
		this.#watches = sets.size === 0 ? NO_WATCHES : [...sets].map((set) => reads.watch(set, () => this.#recompile()));
		reads.opened(this);
		this.#compiled = this.#compile();
	}

	/** The plan while the query compiles, else why it does not. */
	get compiled(): Compiled {
		return this.#compiled;
	}

	/** Whether it was closed (by its reader, or because its owner retired). */
	get closed(): boolean {
		return this.#watches === undefined;
	}

	/**
	 * Its read, of `what`, registered now (a commit in between runs it); `load` runs it the first time. The read of a
	 * closed query is closed: it is never registered and never runs (no statement of the old plan may enter the index
	 * again).
	 */
	read(what: ReadKind, sink: ReadSink): OpenRead {
		const read = new OpenRead(this, what, sink);
		if (!this.closed) this.#read = read;
		return read;
	}

	/** `read` was closed: the query keeps nothing of it. */
	forget(read: OpenRead): void {
		if (this.#read === read) this.#read = undefined;
	}

	/** Its reads leave the index and it stops following bindings: no commit runs them again. */
	close(): void {
		if (this.#watches === undefined) return;
		for (const release of this.#watches) release();
		this.#watches = undefined;
		this.site.store.reads.closed(this);
		this.#read?.close();
		this.#owner.closed?.();
	}

	#compile(): Compiled {
		const { query, table, projection, shapes } = this.spec;
		try {
			const plan = new ReadPlan(query, table, projection, this.#shape, this.site.store.reads, shapes);
			return { kind: "compiled", plan };
		} catch (error) {
			return { kind: "failed", error };
		}
	}

	/** A binding changed: the query is compiled for the tables as they are now, and its owner reads again. */
	#recompile(): void {
		if (this.#watches === undefined) return;
		this.#compiled = this.#compile();
		this.#read?.register();
		this.#owner.rebound();
	}
}

/** One read of an open query: registered with the store while the query compiles. */
export class OpenRead implements RunSink {
	readonly what: ReadKind;
	readonly #query: OpenQuery;
	readonly #sink: ReadSink;
	#read: Read | undefined;
	/** The last registered read while its plan does not compile: the next one takes over its window's progress. */
	#last: Read | undefined;
	/** Its window's loads waiting for or in their turn, oldest first, until each settled or was released. */
	readonly #turns = new Set<LoadTurn>();
	/** The load it queued last while that one has not settled: its `upTo` is the furthest a queued load takes. */
	#newest: LoadTurn | undefined;
	/** Set by a failure while loads were queued; the next good value clears it and their marks (`resumeLoads`). */
	#suspended = false;
	/** The load it queued last and its place in the queue, while later requests may join it: its turn has not come. */
	#joinable: { readonly turn: LoadTurn; readonly queued: QueuedWork<void> } | undefined;
	#closed: boolean;
	/** Counts its adoptions and registrations: a first run that either overtook is dropped. */
	#generation = 0;
	/**
	 * Counts its registrations: a run belongs to the registration that computed it. A commit's step may have run the
	 * read before a binding changed; that run is of a plan the query no longer has and is dropped when the commit
	 * adopts it. Closing registers nothing, so a run a commit made before the close still reaches the sink.
	 */
	#registration = 0;

	constructor(query: OpenQuery, what: ReadKind, sink: ReadSink) {
		this.#query = query;
		this.what = what;
		this.#sink = sink;
		this.#closed = query.closed;
		this.register();
	}

	/** The registered read, while the query compiles and this read is open. */
	get read(): Read | undefined {
		return this.#read;
	}

	/**
	 * Enters a read of the query's current plan into the index (the previous one leaves it). Entered before its first
	 * run: a commit in between runs it (a read without a result is never skipped).
	 */
	register(): void {
		const reads = this.#query.site.store.reads;
		const previous = this.#read ?? this.#last;
		if (this.#read !== undefined) reads.delete(this.#read);
		this.#read = undefined;
		this.#generation++;
		const compiled = this.#query.compiled;
		if (this.#closed) return;
		const registration = ++this.#registration;
		if (compiled.kind === "failed") {
			// A window's requests and end wait for the plan that compiles again.
			this.#last = previous;
			return;
		}
		this.#last = undefined;
		this.#read = new Read(compiled.plan, this.what, this, registration, previous);
		reads.add(this.#read);
	}

	/** A run of one of its reads, inside a batch: handed to its sink unless an earlier registration made it. */
	adopt(run: ReadRun, read: Read): void {
		if (read.registration !== this.#registration) return;
		this.#generation++;
		this.#sink.adopt(run);
	}

	/**
	 * A window's `more`: one page more behind its end, taken by a load in the commit queue at the point it is asked
	 * (design §11). The load queued last takes it while nothing was queued after that load and its turn has not come;
	 * else a load of its own is queued now. A request with a queued load is that load's: a commit's step takes only the
	 * requests no queued load takes (`Window.loadQueuedFrom`).
	 */
	more(context: Context): void {
		const window = this.#read?.window;
		if (window === undefined) return;
		window.more();
		this.#queue(window.requested, window.requested, context);
	}

	/**
	 * Loads the requests its window was asked and no run or queued load takes: asked while its first load read (that
	 * run took the requests asked before it read).
	 */
	loadAsked(context: Context): void {
		const window = this.#read?.window;
		if (window === undefined || !window.asked || (this.#newest?.upTo ?? 0) >= window.requested) return;
		this.#queue(window.took + 1, window.requested, context);
	}

	/**
	 * Its list published a failure (the calls waiting reject, their requests stay): the loads queued for them take
	 * nothing at their turn while the list stays failed, and still cover their requests; a request asked while they are
	 * suspended gets a load of its own (design §11).
	 */
	suspendLoads(): void {
		for (const turn of this.#turns) turn.suspended = true;
		this.#suspended = this.#turns.size > 0;
	}

	/** Its list shows a good value again (a commit's run healed it): the loads it suspended read at their place. */
	resumeLoads(): void {
		if (!this.#suspended) return;
		for (const turn of this.#turns) turn.suspended = false;
		this.#suspended = false;
	}

	/** How many `more` requests its window's good adopted runs took (across its registrations). */
	get took(): number {
		return (this.#read ?? this.#last)?.window?.took ?? 0;
	}

	/** Whether a table it reads is being created or migrated: it runs once the table is ready. */
	get held(): boolean {
		const read = this.#read;
		const { reads } = this.#query.site.store;
		return read?.plan.uses.some((use) => reads.isHeld(use.table)) === true;
	}

	/**
	 * Runs it once, outside a commit, and adopts the run in a batch; resolves with that run, `undefined` when a
	 * registration or adoption overtook it, a table it reads is held (it runs when the table is ready), or it was
	 * closed. Outside the commit queue, also a window's first load: it extends no rows, and until it has a result every
	 * commit over its tables runs the read, whose adoption drops a load that read before it (`extend` is in the queue).
	 * Nothing throws: a query that does not compile and a run that fails are failed runs. It runs under `context` (its
	 * query's, or with a signal of the load's own: a shared read's, a window's).
	 */
	async load(context: Context): Promise<ReadRun | undefined> {
		const { site, compiled } = this.#query;
		if (this.#closed) return undefined;
		if (compiled.kind === "failed") {
			const failed: ReadRun = { kind: "failed", error: compiled.error };
			site.batch.within(() => this.#sink.adopt(failed), context);
			return failed;
		}
		if (this.held) return undefined;
		return this.#run(BETWEEN, context);
	}

	/**
	 * Queues a load of its window's requests `from` through `upTo`, or lets the load it queued last take them while it
	 * may. Nothing when it is closed or a table it reads is held (its rebound successor's runs take the requests).
	 */
	#queue(from: number, upTo: number, context: Context): void {
		const joinable = this.#joinable;
		// A suspended load takes no request asked after the failure; resumed by a heal, it takes the next one again.
		if (joinable?.queued.last === true && !joinable.turn.suspended) {
			joinable.turn.upTo = upTo;
			return;
		}
		if (this.#closed || this.held) return;
		// The queued work holds its read only through the turn, which `close` empties: a closed window's load still
		// waiting behind an export keeps neither the window nor its rows, nor its context.
		const turn: LoadTurn = { read: this, context, from, upTo, suspended: false };
		this.#turns.add(turn);
		this.#newest = turn;
		if (this.#turns.size === 1) this.#told();
		const queued = this.#query.site.store.inLine(async () => {
			const { read, context: under } = turn;
			if (read !== undefined) await read.#load(turn, under!);
		});
		this.#joinable = { turn, queued };
	}

	/**
	 * `turn`'s load, at its turn, between commits: it reads only the rows behind the end, so the rows it extends are the
	 * database's and no commit's adoption comes between its read and its own. Nothing when the commits before it took
	 * its requests, its window has no good run yet (its first run takes them, or the load after it, `loadAsked`), or its
	 * list failed after they were asked and has not healed (`suspendLoads`): the requests are then the next commit's
	 * run's, or the load of a request asked after the failure. One overtaken by a registration is dropped: its list reads
	 * the target again (`rebound`), whose window takes them.
	 */
	async #load(turn: LoadTurn, context: Context): Promise<void> {
		if (this.#joinable?.turn === turn) this.#joinable = undefined;
		if (!turn.suspended && this.#read?.window?.askedUpTo(turn.upTo) === true)
			await this.#run({ kind: "load", upTo: turn.upTo }, context);
		if (!this.#turns.delete(turn)) return;
		if (this.#newest === turn) this.#newest = undefined;
		this.#told();
	}

	/** Tells its window the first request its oldest queued load takes (none queued: `undefined`). */
	#told(): void {
		const oldest: LoadTurn | undefined = this.#turns.values().next().value;
		(this.#read ?? this.#last)?.window?.loadQueuedFrom(oldest?.from);
	}

	/** Its queued loads do nothing when their turn comes, and keep neither this read nor their context. */
	#release(): void {
		for (const turn of this.#turns) {
			turn.read = undefined;
			turn.context = undefined;
		}
		this.#turns.clear();
		this.#joinable = undefined;
		this.#newest = undefined;
		this.#suspended = false;
	}

	/** One run of its read and its adoption, unless it was closed, re-registered or held meanwhile, or overtaken. */
	async #run(at: RunAt, context: Context): Promise<ReadRun | undefined> {
		const read = this.#read;
		if (read === undefined || this.held) return undefined;
		const { site } = this.#query;
		const generation = this.#generation;
		const run = await site.store
			.read((executor) => read.fetch(executor, context, at), context)
			.catch((error: unknown): ReadRun => ({ kind: "failed", error }));
		if (this.#generation !== generation) return undefined;
		site.batch.within(() => read.adopt(run), context);
		return run;
	}

	/** Leaves the index: no commit runs it again. A run a commit made already still reaches its sink. */
	close(): void {
		if (this.#closed) return;
		this.#closed = true;
		this.#generation++;
		if (this.#read !== undefined) this.#query.site.store.reads.delete(this.#read);
		this.#read = undefined;
		this.#last = undefined;
		this.#query.forget(this);
		this.#release();
	}
}

/**
 * A window's load waiting for or in its turn in the commit queue (`OpenRead.more`): its read and context until it ran or
 * its read closed (`undefined` then: the turn does nothing), the requests it takes (its window's `from` through `upTo`,
 * raised while later requests join it), and whether a failure of its list suspended it.
 */
type LoadTurn = {
	read: OpenRead | undefined;
	context: Context | undefined;
	readonly from: number;
	upTo: number;
	suspended: boolean;
};
