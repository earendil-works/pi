// Readers of named queries (slice 14 §3.2): what `self.liveQuery`, `self.count` and `self.list` have in common. A
// reader holds the named query and its arguments as the factory gave them (a value, or a watchable the arguments
// follow), opens once the provider is live, and reads again when the provider has another live instance or the
// arguments change: its member shows the previous value until the new read's first run is adopted.

import type { Context } from "../context/index.ts";
import { ChordError, invalid } from "../data/index.ts";
import { canonicalJsonOnly } from "../data/internal.ts";
import type { JsonValue } from "../json.ts";
import {
	type Batch,
	type Demand,
	type Dependent,
	type DeriveSource,
	type FramedSource,
	notReady,
	Source,
	valueless,
} from "../state/internal.ts";
import type { NamedQueryHandle, NamedTarget, OwnQuery, QueriesChange, QueryFollower } from "./named-query.ts";

/** The arguments a factory gave a reader: a value, or a watchable the arguments follow. */
export type GivenArguments =
	| { readonly kind: "fixed"; readonly value: JsonValue }
	| { readonly kind: "following"; readonly source: DeriveSource };

/**
 * How opening a reader ended: it has a value; its read has not run yet (a table it reads is being created or
 * migrated: no failure, it runs when the table is ready); it waits on a failure (the provider, its arguments, its
 * first run); or its own code broke.
 */
export type Opened =
	| { readonly kind: "ready" }
	| { readonly kind: "loading" }
	| { readonly kind: "waiting"; readonly error: unknown }
	| { readonly kind: "broken"; readonly error: unknown };

/**
 * What a reader reads through and feeds: a live query, a count, a list. The source that has the reader's value: its
 * attempt follows it while it waits.
 */
export type Reading = FramedSource & {
	/** Reads `target` from now on; resolves once its first run settled (adopted, overtaken or held). */
	read(target: NamedTarget, context: Context): Promise<unknown>;
	/** What it should read cannot be read: the source fails, and nothing read before may heal it. */
	fail(error: unknown, context: Context): void;
	/**
	 * What it reads stopped serving (a facade on its path stopped, D115): it keeps its last value and reads nothing, as
	 * when its provider retires, until it reads again.
	 */
	retire(): void;
	/**
	 * Nothing follows it any more (ERNDL-1242): its reads stop (they leave the store's index), its value goes; a list's
	 * window, requests and kept end go too (a first page when it reads again).
	 */
	pause(): void;
	/** Its attempt ended. */
	detach(error: Error): void;
};

/**
 * Where a reader stands. `declared` until its attempt opens or arms it; `opening` while its attempt opens it before
 * going live (something follows it then) and it has no read yet: a move wakes the attempt; `reading` with a read open;
 * once armed (ERNDL-1242), `paused` while nothing follows it (no read, its arguments neither followed nor computed) and
 * `waiting` while something does and it cannot read yet (arguments without a value, or a target that failed: a move
 * tries again); `closed` with its attempt. Every state but `declared` and `closed` has its attempt's context.
 */
type ReaderState =
	| { readonly kind: "declared" }
	| { readonly kind: "opening"; readonly context: Context }
	| { readonly kind: "reading"; readonly context: Context }
	| { readonly kind: "paused"; readonly context: Context }
	| { readonly kind: "waiting"; readonly context: Context }
	| { readonly kind: "closed" };

const DECLARED: ReaderState = { kind: "declared" };

const CLOSED: ReaderState = { kind: "closed" };

/**
 * One reader of an attempt: opened before the attempt goes live when something follows it then, closed at its end. It
 * opens its `reading` once the provider is live, and reads again whenever what it reads moves. Once its attempt arms
 * it (`arm`), it reads only while something follows its source (ERNDL-1242): resumed by the first follower, paused a
 * microtask after the last one went.
 */
export class Reader implements Demand, GivenFollower {
	readonly #given: GivenQuery;
	readonly #reading: Reading;
	/** Tells its attempt, waiting on it, that what it reads moved before it could read anything. */
	readonly #wake: () => void;
	#state: ReaderState = DECLARED;

	constructor(given: GivenQuery, reading: Reading, wake: () => void) {
		this.#given = given;
		this.#reading = reading;
		this.#wake = wake;
	}

	/** The source that changes when the reader gets a value. */
	get source(): FramedSource {
		return this.#reading;
	}

	/** The source its arguments follow; `undefined` for arguments given as a value. */
	get argumentsSource(): DeriveSource | undefined {
		return this.#given.argumentsSource;
	}

	/**
	 * Whether something follows its source as its attempt (under `context`) opens its readers: then it is opening, and
	 * follows its arguments' source at once (a reader declared before it, which its arguments read, is followed through
	 * them before it opens).
	 */
	wanted(context: Context): boolean {
		if (this.#reading.followers === 0) return false;
		this.#begin(context);
		return true;
	}

	/**
	 * Opens the read (the provider is live: its attempt's dependencies are), under `context` (its attempt's or
	 * admission's), and resolves once its first run settled. Called again while its attempt waits on it: a reader with a
	 * value is ready, one that never read tries again, one whose run failed waits for its next good run.
	 */
	async open(context: Context): Promise<Opened> {
		if (this.#state.kind === "declared") this.#begin(context);
		const state = this.#state;
		if (state.kind === "opening") {
			let target: NamedTarget;
			try {
				target = this.#given.target(state.context);
			} catch (error) {
				// Refused arguments and a throwing builder are the reader's own code (`invalid`, a plain error); a provider
				// or arguments not ready yet are waited for.
				return { kind: isOwnCode(error) ? "broken" : "waiting", error };
			}
			this.#state = { kind: "reading", context: state.context };
			await this.#reading.read(target, state.context);
		}
		const source = this.#reading;
		if (source.ready) return { kind: "ready" };
		const failure = source.failure;
		return failure === undefined ? { kind: "loading" } : { kind: "waiting", error: failure.error };
	}

	/**
	 * Its attempt went past its readers' step (under `context`, its attempt's): from now on it reads only while something
	 * follows its source, starting now if something does.
	 */
	arm(context: Context): void {
		const state = this.#state;
		if (state.kind === "declared") {
			this.#given.follow(this);
			this.#state = { kind: "paused", context };
		} else if (state.kind === "opening") {
			// Wanted, and nothing follows it any more (its attempt took it as done): it tries again when followed.
			this.#state = { kind: "waiting", context: state.context };
		}
		this.#reading.arm(this);
	}

	/**
	 * Something follows it (checked a microtask after its followers changed): a paused reader follows its arguments'
	 * source and reads what its query targets now (a failure of that is its member's, and it waits for a move);
	 * arguments that read a followed member with no value yet (a list's rows that it names) are waited for: their first
	 * value moves it, and it reads then.
	 */
	resume(): void {
		const state = this.#state;
		if (state.kind !== "paused") return;
		this.#given.demand();
		this.#tryRead(state.context);
	}

	/**
	 * Nothing follows it any more: from reading or waiting it pauses, its read stops and its source lets go of its value
	 * or failure, its arguments are neither followed nor computed.
	 */
	pause(): void {
		const state = this.#state;
		if (state.kind !== "reading" && state.kind !== "waiting") return;
		this.#state = { kind: "paused", context: state.context };
		this.#given.undemand();
		this.#reading.pause();
	}

	/** Its attempt ended: no commit runs its reads again, its member's reads throw `error`. */
	close(error: Error): void {
		const state = this.#state;
		this.#state = CLOSED;
		if (state.kind === "opening" || state.kind === "reading" || state.kind === "waiting") this.#given.undemand();
		this.#given.release();
		this.#reading.detach(error);
	}

	/** It opens under `context`: it follows what it reads, and its arguments' source. */
	#begin(context: Context): void {
		this.#given.follow(this);
		this.#given.demand();
		this.#state = { kind: "opening", context };
	}

	/** Reads what its query targets once it can (its arguments have a value, its provider is live); else it waits. */
	#tryRead(context: Context): void {
		let target: NamedTarget | undefined;
		try {
			target = this.#given.targetOnceValued(context);
		} catch (error) {
			this.#state = { kind: "waiting", context };
			// A provider not live yet is waited for (its next live instance moves it); anything else fails its member.
			if (!notReady(error)) this.#reading.fail(error, context);
			return;
		}
		if (target === undefined) {
			this.#state = { kind: "waiting", context };
			return;
		}
		this.#state = { kind: "reading", context };
		// A failure of the run is the member's (a failed member); nothing awaits it.
		void this.#reading.read(target, context);
	}

	/** What it reads stopped serving: reading, it keeps its last value until what it reads moves again. */
	gone(): void {
		if (this.#state.kind === "reading") this.#reading.retire();
	}

	/**
	 * What it reads moved. Reading, the new read replaces the current one once its first run is adopted; opening, its
	 * attempt waits on it and tries again; waiting, it tries to read; paused, nothing reads (its next resume reads what
	 * it targets then). While reading, a path not bound yet (resolving it finds an object or reference on it loading,
	 * by its state: D125) is a gap, no failure: it keeps its last value and its requests and reads at the next move,
	 * which that object's going live tells. A failed or ended provider or reference on the path (whatever its error's
	 * code), refused arguments and a builder that throws fail it.
	 */
	moved(): void {
		const state = this.#state;
		switch (state.kind) {
			case "opening":
				this.#wake();
				return;
			case "waiting":
				this.#tryRead(state.context);
				return;
			case "reading":
				this.#reread(state.context);
				return;
		}
	}

	/** Reading, it reads what its query targets now (`moved`). */
	#reread(context: Context): void {
		const resolved = this.#given.handle.resolve();
		if (resolved.kind === "loading") {
			this.#reading.retire();
			return;
		}
		if (resolved.kind === "failed") {
			this.#reading.fail(resolved.error, context);
			return;
		}
		let target: NamedTarget;
		try {
			target = this.#given.targetOf(resolved.query, context);
		} catch (error) {
			this.#reading.fail(error, context);
			return;
		}
		// A failure of the run is the member's (a failed member with its last value); nothing awaits it.
		void this.#reading.read(target, context);
	}
}

/** Whether `error` is of the reader's own code: arguments the schema refused, or a builder that threw. */
function isOwnCode(error: unknown): boolean {
	return error instanceof ChordError ? error.code === "invalid" : true;
}

/** Who a given query tells: its reader. */
type GivenFollower = {
	/** What it reads moved (another declaration, other arguments): it reads again. */
	moved(): void;
	/** What it reads stopped serving (a facade on its path stopped): it keeps its last value. */
	gone(): void;
};

/**
 * A named query with the arguments a factory gave it: what it reads now (`target`), and a call whenever that changes
 * (another live instance of the provider, a facade member moving or stopping on its path, other arguments by
 * canonical JSON, while its reader reads), made after the batch that changed it.
 */
export class GivenQuery implements Dependent, QueryFollower {
	readonly handle: NamedQueryHandle;
	readonly #args: GivenArguments;
	readonly #batch: Batch;
	/** The canonical JSON of the arguments read last; `undefined` before the first read and after a failed one. */
	#read: string | undefined;
	/** Its reader, while it follows (it is its own follower of the handle: no closure per reader). */
	#follower: GivenFollower | undefined;
	/** The arguments' source while its reader reads (followed and compared: `demand`). */
	#source: Source | undefined;
	/** Set from an invalidation until the batch's flush compares the arguments. */
	#checking = false;

	constructor(handle: NamedQueryHandle, args: GivenArguments, batch: Batch) {
		this.handle = handle;
		this.#args = args;
		this.#batch = batch;
	}

	/** The source the arguments follow; `undefined` for arguments given as a value. */
	get argumentsSource(): DeriveSource | undefined {
		const args = this.#args;
		return args.kind === "following" ? args.source : undefined;
	}

	/**
	 * What reading the query reads now: the provider's declaration for the arguments' value. Throws while the provider
	 * is not live or the arguments have no value; arguments the provider refuses throw its `invalid/args`.
	 */
	target(context: Context): NamedTarget {
		return this.targetOf(this.handle.provided(), context);
	}

	/**
	 * What reading the provider's declaration `provided` reads for the arguments' value: the arguments checked and the
	 * builder run (its errors and refused arguments throw).
	 */
	targetOf(provided: OwnQuery, context: Context): NamedTarget {
		this.#read = undefined;
		const target = provided.target(this.#value(), context);
		this.#read = target.sharing.args;
		return target;
	}

	/**
	 * As `target`, after its activation (ERNDL-1242): `undefined` while the arguments read a followed member that has
	 * no value yet (they move once it has one).
	 */
	targetOnceValued(context: Context): NamedTarget | undefined {
		const args = this.#args;
		if (args.kind === "following" && args.source instanceof Source && valueless(args.source)) {
			// Nothing read: their first value is a move, whatever was read before a pause.
			this.#read = undefined;
			return undefined;
		}
		return this.target(context);
	}

	/**
	 * Tells `follower` from now on whenever `target` would read something else or nothing, until `release`; the
	 * arguments' changes only while its reader reads (`demand`).
	 */
	follow(follower: GivenFollower): void {
		this.#follower = follower;
		this.handle.follow(this);
	}

	/**
	 * Its reader reads, or is about to (ERNDL-1242): the arguments' source is followed meanwhile (a paused reader
	 * behind the arguments runs too), and its changes are compared.
	 */
	demand(): void {
		const args = this.#args;
		// A constant never changes: only a source is followed.
		if (args.kind !== "following" || !(args.source instanceof Source)) return;
		this.#source = args.source;
		args.source.dependents.add(this);
		args.source.follow();
	}

	/**
	 * Its reader paused or ended: the arguments' source is neither followed nor compared, and the arguments read last
	 * are forgotten (its next read computes them anew).
	 */
	undemand(): void {
		const source = this.#source;
		this.#read = undefined;
		if (source === undefined) return;
		this.#source = undefined;
		source.dependents.delete(this);
		source.unfollow();
	}

	release(): void {
		this.handle.unfollow(this);
		this.#follower = undefined;
	}

	/** What its handle's reference reads changed: its reader reads again, or keeps its value, when it concerns it. */
	queriesChanged(change: QueriesChange): void {
		if (!this.handle.concerns(change)) return;
		if (change.kind === "gone") this.#follower?.gone();
		else this.#follower?.moved();
	}

	/** The arguments' source changed in the current batch: compared once the batch delivered (no compute here). */
	invalidate(): void {
		if (this.#checking) return;
		this.#checking = true;
		this.#batch.flushing((context) => {
			this.#checking = false;
			// Its reader paused since: nothing compares its arguments (its resume computes them anew).
			if (this.#source === undefined) return;
			let now: string | undefined;
			try {
				now = canonicalJsonOnly(this.#value(), context);
			} catch {
				// Arguments that cannot be computed, or are no JSON: the reader tries to read and shows that failure.
				now = undefined;
			}
			if (now === undefined || now !== this.#read) this.#follower?.moved();
		});
	}

	sourceRetired(): void {}

	/**
	 * The arguments' value. A reader opens before its attempt's natives, followed sources and pinned keys (an attempt
	 * waiting on a read holds none): arguments computed from one have no value then and would get none while the
	 * attempt waits. That is the reader's own code, refused as such, not waited for.
	 */
	#value(): JsonValue {
		const args = this.#args;
		if (args.kind === "fixed") return args.value;
		try {
			return args.source.value;
		} catch (error) {
			if (!(error instanceof ChordError) || error.code !== "not_ready") throw error;
			const rule = "a reader's arguments read references, registries, writables and earlier reads";
			throw invalid(
				"args",
				`query "${this.handle.label}": ${rule}, not a followed source or a native (${error.message})`,
			);
		}
	}
}
