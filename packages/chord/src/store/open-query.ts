// Open queries (slice 14 §3.2, §5): a query kept compiled against the store's bindings for as long as someone reads
// it, and the reads of it (a live query's, a list's window). The query compiles once into a plan; when a column set
// it names is bound, moved, dropped or its table becomes ready after a migration, it compiles again, its reads are
// registered for the new plan and its owner is told, which reads again (rows and order may be others everywhere). A
// query that cannot be compiled (a set nobody serves, a column that is not what it was written for) is a failed run
// of each read, not a throw.

import type { Context } from "../context/index.ts";
import type { Batch } from "../state/internal.ts";
import type { Query } from "./query.ts";
import { Read, type ReadKind, type ReadRun, type ReadSink, type RunSink } from "./read.ts";
import { type Projection, ReadPlan, type ShapeSlot } from "./read-plan.ts";
import { setsOf } from "./reads.ts";
import type { ChordStore } from "./store.ts";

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
	/** Its window's `extend` waiting for or in its turn, until it settled or the read closed. */
	#turn: ExtendTurn | undefined;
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

	/** A window takes one page more behind its end at its next run. */
	more(): void {
		this.#read?.more();
	}

	/** Whether its window was asked for more than its last good adopted run took. */
	get asked(): boolean {
		return this.#read?.asked === true;
	}

	/** How many `more` requests its window's good adopted runs took (across its registrations). */
	get took(): number {
		return (this.#read ?? this.#last)?.took ?? 0;
	}

	/** Whether a table it reads is being created or migrated: it runs once the table is ready. */
	get held(): boolean {
		const read = this.#read;
		const { reads } = this.#query.site.store;
		return read?.plan.uses.some((use) => reads.isHeld(use.table)) === true;
	}

	/** Its result is unknown from now on: the next commit over its tables runs it, whatever it writes. */
	forget(): void {
		this.#read?.forget();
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
		return this.#run(context);
	}

	/**
	 * A window's load of the requests its runs have not taken, in the commit queue, between commits: it reads only the
	 * rows behind the end, so the rows it extends must be the database's, and no commit's adoption may come between its
	 * read and its own (a delete behind the end is no candidate of the window). `undefined` (nothing read) when the
	 * commits before it took them all.
	 */
	extend(context: Context): Promise<ReadRun | undefined> {
		if (this.#closed || this.held) return Promise.resolve(undefined);
		// The queued work holds its read only through its turn, which `close` empties and settles: a closed window's turn
		// still waiting behind an export keeps neither the window nor its rows, nor its context, and its waiter goes on.
		const turn: ExtendTurn = { read: this, context, done: Promise.withResolvers() };
		this.#turn = turn;
		this.#query.site.store
			.inLine(async () => {
				const { read, context: under } = turn;
				turn.done.resolve(read === undefined ? undefined : await read.#extended(turn, under!));
			})
			.catch((error: unknown) => turn.done.reject(error));
		return turn.done.promise;
	}

	/** `turn`'s run, at its turn: only while its window still asks for more than its runs took. */
	async #extended(turn: ExtendTurn, context: Context): Promise<ReadRun | undefined> {
		const run = this.#read?.asked === true ? await this.#run(context) : undefined;
		if (this.#turn === turn) this.#turn = undefined;
		return run;
	}

	/** One run of its read and its adoption, unless it was closed, re-registered or held meanwhile, or overtaken. */
	async #run(context: Context): Promise<ReadRun | undefined> {
		const read = this.#read;
		if (read === undefined || this.held) return undefined;
		const { site } = this.#query;
		const generation = this.#generation;
		const run = await site.store
			.read((executor) => read.fetch(executor, context), context)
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
		const turn = this.#turn;
		this.#turn = undefined;
		if (turn === undefined) return;
		turn.read = undefined;
		turn.context = undefined;
		turn.done.resolve(undefined);
	}
}

/**
 * A window's `extend` waiting for its turn in the commit queue: its read and context until it ran or its read closed
 * (`undefined` then: the turn does nothing), and what its caller awaits.
 */
type ExtendTurn = {
	read: OpenRead | undefined;
	context: Context | undefined;
	readonly done: PromiseWithResolvers<ReadRun | undefined>;
};
