// An object's documents (§9, P2, slice 6a §1.2, §10): its slots across attempts, its line (its transactions and line
// jobs run one at a time), the seal fence over the transaction holding the line, the factory's pins between attempts,
// the activation's loads and the residency of keyed documents; a commit's telemetry (its event, its duration, slice 9).

import type { TelemetryContext } from "@earendil-works/pi-telemetry";
import { abortOrigin } from "../context/abort-origin.ts";
import type { Context } from "../context/index.ts";
import { ChordError } from "../data/index.ts";
import type { Batch } from "../state/internal.ts";
import type { ChordStore } from "../store/store.ts";
import { chordMetrics, untraced } from "../telemetry.ts";
import type { CommitPersistence, DocumentDefinition, JsonObject, KeyedBy } from "./definition.ts";
import { SealToken } from "./fence.ts";
import { type HandleOf, type KeyDeclarer, Keyed, Singleton } from "./handles.ts";
import { KeyedSlot } from "./keyed-slot.ts";
import { Line } from "./line.ts";
import { Persistence } from "./persistence.ts";
import { Residency } from "./residency.ts";
import { type AnyDefinition, SingletonSlot } from "./slot.ts";
import { Transaction } from "./transaction.ts";

/**
 * A transaction (a document change or retirement, `self.tx`, a job start) that did not commit because the context it
 * was started with ended first: a root whose `fn` settled, a caller that cancelled (also a caller object's end). Not
 * when its own object's end cancelled it (ERNDL-1190). `error` is that context's abort reason, naming the scope that
 * ended (decision "Mistakes that wait are reported at once" (e)).
 */
export type TransactionCancelled = {
	readonly kind: "transaction_cancelled";
	readonly object: string;
	readonly error: unknown;
};

/**
 * Who owns an object's documents: the object's name, batch and context, its store address, its live failure, and where
 * a cancelled transaction is reported.
 */
export type DocumentsOwner = {
	/** The owner's name in errors. */
	readonly label: string;
	readonly batch: Batch;
	/** The object's context: shared cold loads run under it (rule 11). */
	readonly context: Context;
	/** The host's store and the object's owner name in it (its type, R2), when it has one. */
	readonly store: { readonly store: ChordStore; readonly owner: string } | undefined;
	/** A document the code cannot read fails the live object `broken` (slice 6a §1.4); ignored when it is not live. */
	fail(error: ChordError): void;
	/** Reports a transaction its context's end cancelled (the host's `onError`). */
	report(error: TransactionCancelled): void;
	/**
	 * A commit under `context` passed the seal fence (into the store's step, or adopted in memory): no seal withdraws it
	 * from here on, so the calls it runs under are answered with their results through a change of their admission.
	 */
	committed(context: Context): void;
	/** The host's telemetry adapter: commit durations go to its metrics. */
	readonly telemetry: TelemetryContext;
};

/** No pins held: the shared empty list. */
const NO_PINS: readonly (() => void)[] = [];

/** No slots (most objects declare no document): the shared empty map; never written (it has no entry to drop). */
const NO_SLOTS = new Map<string, SingletonSlot | KeyedSlot>();

/**
 * The documents of one object, from its first activation to its end: one slot per declared name, kept across
 * attempts, and the line. Each attempt declares its handles under its own seal token; the object's own transactions
 * (job outcomes) run under `own`, sealed only by the object's end.
 */
export class Documents {
	/** The owner's name in errors. */
	readonly label: string;
	readonly batch: Batch;
	/** The object's context. */
	readonly context: Context;
	readonly line = new Line();
	/** Its residency, made by the first keyed slot that asks (most objects have no keyed document). */
	#residency: Residency | undefined;
	readonly #owner: DocumentsOwner;
	/** The token of the object's own transactions: sealed with the object (`seal`). */
	readonly own = new SealToken();
	/** Its slots by name, made by the first declaration (most objects declare no document). */
	#slots: Map<string, SingletonSlot | KeyedSlot> | undefined;
	/** The transaction holding the line, until it settles or its token is sealed. */
	#holder: Transaction | undefined;
	/** `sealed`: the object is ending; its documents stay readable, its transactions throw `released`. */
	#state: "open" | "sealed" | "ended" = "open";
	/** The pins the last factory that returned declared (`at(key)`): held until the next one returns (rule 6). */
	#pins: readonly (() => void)[] = NO_PINS;

	constructor(owner: DocumentsOwner) {
		this.label = owner.label;
		this.batch = owner.batch;
		this.context = owner.context;
		this.#owner = owner;
	}

	/** The host's store, when it has one (a transaction's step checks commit through it, ERNDL-1354). */
	get store(): ChordStore | undefined {
		return this.#owner.store?.store;
	}

	/**
	 * The idle persisted keyed documents and their eviction. A sweep's only rejection is `onLine`'s `released` once
	 * the object ended (a sweep itself drops trackers in memory and does not throw): nothing to report. One made after
	 * the object ended (a slot dropped at its end) evicts nothing.
	 */
	get residency(): Residency {
		let residency = this.#residency;
		if (residency === undefined) {
			residency = new Residency((sweep) => void this.onLine(async () => sweep()).catch(() => {}));
			if (this.#state === "ended") residency.end();
			this.#residency = residency;
		}
		return residency;
	}

	/**
	 * A handle to `definition`'s slot for an attempt sealed by `token`, whose `at(key)` pins `declarer` takes: the slot
	 * made by the first declaration of its name, checked against the values for later ones (`SlotDefinition.check`).
	 * "Declared twice" is the attempt's check.
	 */
	declare<D extends DocumentDefinition<JsonObject, KeyedBy, boolean>>(
		definition: D,
		token: SealToken,
		declarer: KeyDeclarer,
	): HandleOf<D> {
		const slot = this.#slots?.get(definition.name);
		if (slot !== undefined) slot.definition.check(definition);
		const persistence = slot === undefined && definition.persist ? this.#persistence(definition) : undefined;
		// The definition's `keyed` decides the slot's class and the handle's; its documents are the definition's `T`.
		if (definition.keyed) {
			const keyed = slot ?? this.#add(new KeyedSlot(this, definition, persistence));
			return new Keyed(keyed as KeyedSlot, token, definition.version, declarer) as unknown as HandleOf<D>;
		}
		const singleton = slot ?? this.#add(new SingletonSlot(this, definition, persistence));
		return new Singleton(singleton as SingletonSlot, token, definition.version) as unknown as HandleOf<D>;
	}

	/**
	 * Checks a declaration of `definition` as `declare` would, changing nothing (a reload's staging: a recording factory
	 * declares against the documents the object has).
	 */
	check(definition: AnyDefinition): void {
		this.#slots?.get(definition.name)?.definition.check(definition);
	}

	/**
	 * Takes an attempt's declarations once its factory returned: its `at(key)` pins replace the previous factory's, the
	 * slots it no longer declares are dropped (their watches end; persisted ones load again when declared again), every
	 * declared one hydrated (`initial()`, migrations; a throw fails the activation).
	 */
	hydrate(declared: ReadonlyMap<string, AnyDefinition>, pins: readonly (() => void)[], context: Context): void {
		const previous = this.#pins;
		this.#pins = pins;
		for (const release of previous) release();
		const slots = this.#slots ?? NO_SLOTS;
		// A dropped persisted slot goes whole, its loaded documents too: observably the same as keeping them, since
		// every committed write is in the store and a later declaration reloads from there.
		for (const [name, slot] of slots) {
			if (declared.has(name)) continue;
			slots.delete(name);
			slot.drop();
		}
		for (const [name, definition] of declared) slots.get(name)!.hydrate(definition, context);
	}

	/**
	 * Loads, in one line job, every persisted singleton not loaded yet and every pinned key not loaded since it was
	 * pinned (an attempt's activation, before it goes live, rule 6); `undefined` when nothing is persisted. A failure
	 * fails the activation.
	 */
	load(context: Context): Promise<void> | undefined {
		const slots = this.#slots;
		if (slots === undefined) return undefined;
		const persisted = [...slots.values()].filter((slot) => slot.persisted !== undefined);
		// In memory only: nothing to wait for (an activation without persisted documents takes no extra turn).
		if (persisted.length === 0) return undefined;
		return this.onLine(async () => {
			for (const slot of persisted) await slot.loadDeclared(context);
		});
	}

	/**
	 * Runs `job` on the line (a cold load, a page of keys, an eviction sweep); refused `released` once the object is
	 * ending or `token` (the handle's that asks, when the job is one handle's) is sealed, a job queued before either
	 * included (anything taking the line after the seal is refused, rule 4).
	 */
	async onLine<T>(job: () => Promise<T>, token?: SealToken): Promise<T> {
		if (this.#state !== "open" || token?.sealed) throw this.released();
		const release = await this.line.acquire();
		try {
			if (this.#state !== "open" || token?.sealed) throw this.released();
			return await job();
		} finally {
			release();
		}
	}

	/**
	 * Runs `fn` as one transaction on the line under `token` and commits what it drafted (§9): a throw, an abort of
	 * `context`, the token's seal or the object's end discards everything; one that did not commit while `context` was
	 * aborted is also reported (`transaction_cancelled`): an empty `catch` cannot hide a change that never happened.
	 * Not when its own object's end cancelled it (`#ownEnd`, ERNDL-1190).
	 * `persistence` defers storing a run state's change (D8).
	 */
	async tx<R>(
		fn: (tx: Transaction) => R | Promise<R>,
		token: SealToken,
		context: Context,
		persistence?: CommitPersistence,
	): Promise<R> {
		this.batch.assertOutside("tx");
		this.assertAdmitted(token);
		const release = await this.line.acquire();
		const tx = new Transaction(this, token, release, context, persistence);
		let admitted = false;
		try {
			this.assertAdmitted(token);
			admitted = true;
			this.#holder = tx;
			const result = await fn(tx);
			// Timed only when something records: the commit's duration metric, its event on the enclosing span.
			const timed = !untraced(this.#owner.telemetry) || !untraced(context.telemetry);
			const started = timed ? performance.now() : 0;
			// In-memory-only commits are synchronous (W12): no await unless the store's step is taken.
			const step = tx.commit();
			if (step !== undefined) await step;
			if (timed) this.#recordCommit(tx, performance.now() - started, context);
			return result;
		} catch (error) {
			tx.discard();
			// Only a transaction that did not commit reads this; Chord's own run under contexts that never abort.
			const signal = context.abortSignal;
			if (signal?.aborted && !this.#ownEnd(error, tx, admitted, token, signal))
				this.#owner.report({ kind: "transaction_cancelled", object: this.label, error: signal.reason });
			throw error;
		} finally {
			if (this.#holder === tx) this.#holder = undefined;
			release();
			tx.settle();
		}
	}

	/**
	 * Whether `tx`, failed with `error` under the aborted `signal`, was cancelled by its own object's end (ERNDL-1190):
	 * the abort came from a signal the token's owner aborted to end its work (followed back through linked signals: a
	 * caller's cancel or a caller object's end is not it), and the failure is that cancellation (refused at the seal,
	 * cut at it, or the abort's reason itself), not an exception of its own.
	 */
	#ownEnd(error: unknown, tx: Transaction, admitted: boolean, token: SealToken, signal: AbortSignal): boolean {
		if (!token.endedBy(abortOrigin(signal))) return false;
		return !admitted || tx.cutWith(error) || error === signal.reason;
	}

	/**
	 * A commit of `tx` that took `duration` ms (from its start to its adoption): its event on `context`'s span (the
	 * method, routine or job it ran in) and the host's commit duration metric; a commit that changed nothing records
	 * nothing.
	 */
	#recordCommit(tx: Transaction, duration: number, context: Context): void {
		const { documents, ops, writes, rows } = tx.committed();
		if (documents === 0 && writes === 0) return;
		if (!untraced(context.telemetry)) context.telemetry.addEvent("chord.commit", { documents, ops, rows, duration });
		chordMetrics(this.#owner.telemetry.metrics).histogram("chord.commit.duration").record(duration);
	}

	/**
	 * Seals `token` (the seal fence): its transactions are refused from now on, and the one holding the line is
	 * discarded and the line released.
	 */
	fence(token: SealToken): void {
		token.seal();
		if (this.#holder?.token === token) this.#cut();
	}

	/** A commit under `context` passed the seal fence: its owner is told (`DocumentsOwner.committed`). */
	committed(context: Context): void {
		this.#owner.committed(context);
	}

	/** Whether the object ended: its documents read `released` from now on. */
	get ended(): boolean {
		return this.#state === "ended";
	}

	/** Throws `released` once the object ended. */
	assertLive(): void {
		if (this.#state === "ended") throw this.released();
	}

	/** Throws `released` once `token` is sealed or the object is ending: no new work takes the line. */
	assertAdmitted(token: SealToken): void {
		if (token.sealed || this.#state !== "open") throw this.released();
	}

	/** The live object fails `broken` with `error` (a document the code cannot read); ignored when it is not live. */
	fail(error: ChordError): void {
		this.#owner.fail(error);
	}

	/** The object is ending: every transaction is refused, the one holding the line discarded; documents stay readable. */
	seal(): void {
		if (this.#state !== "open") return;
		this.#state = "sealed";
		this.own.seal();
		this.#cut();
	}

	/**
	 * Resolves once the line is free. After `seal` only an admitted step can hold it (every other holder was cut):
	 * the object's teardown waits here, so the step adopts into documents that still exist (slice 6a §1.3).
	 */
	async settled(): Promise<void> {
		const release = await this.line.acquire();
		release();
	}

	/** The persisted slots keyed by addresses of host kind `kind`: the documents of this object belonging to such hosts. */
	hostSlots(kind: string): KeyedSlot[] {
		const slots: KeyedSlot[] = [];
		for (const slot of (this.#slots ?? NO_SLOTS).values()) {
			if (slot instanceof KeyedSlot && slot.persisted !== undefined && slot.definition.current.host?.kind === kind) {
				slots.push(slot);
			}
		}
		return slots;
	}

	/** Drops every document and pin; watches end `ended`, and every later use throws `released`. */
	end(): void {
		this.#state = "ended";
		this.#residency?.end();
		for (const slot of (this.#slots ?? NO_SLOTS).values()) slot.drop();
		this.#slots = undefined;
		this.#pins = NO_PINS;
	}

	/** The `released` error of this object's documents. */
	released(): ChordError {
		return new ChordError({ code: "released", reason: "ended", message: `${this.label}: ended` });
	}

	/** Discards the transaction holding the line and releases the line. */
	#cut(): void {
		const holder = this.#holder;
		this.#holder = undefined;
		holder?.cut();
	}

	#add<S extends SingletonSlot | KeyedSlot>(slot: S): S {
		this.#slots ??= new Map();
		this.#slots.set(slot.definition.current.name, slot);
		return slot;
	}

	/** The store side of persisted `definition`'s documents; the attempt checked the store first (P3). */
	#persistence(definition: AnyDefinition): Persistence {
		const { store, owner } = this.#owner.store!;
		return new Persistence(store, owner, "chord", definition.name, definition.host);
	}
}
