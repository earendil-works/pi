// Registry values (slice 8 §1 "Reading", S2, S3): a registry's composed value as the readers of one version see it, a
// native source. The provider's version reads the composition itself; an older one reads it mapped back with
// `accepts[old].value`, once per composition, kept only while someone reads or follows it; a version the provider
// cannot serve fails `contract_mismatch`. Its readers (attempts that declared it) keep the mapping; its waiters
// (attempts parked on it, a waiting `host.registry`) are woken at every change of whether it is usable, and of its
// failure while it is not (dependency model §9); waited for while it is not, it is on the host's `UnboundClock`. The
// registries it is contributed to learn when its composition is retired, and drop what they built from it (§17).

import { ChordError, isChordError } from "../data/index.ts";
import { asChordError, handedOut, keptError } from "../data/internal.ts";
import { type Batch, FollowedSource, type NativeStart } from "../state/internal.ts";
import type { RegistryContribution } from "./contribution.ts";
import type { Built, RegistryRecord, Retired } from "./record.ts";

/** Who waits for a registry's value (a parked attempt, a `host.registry`): told when it may have changed. */
export interface RegistryWaiter {
	/** The value may have changed (inside its batch: it only records). */
	dependencyMoved(): void;
	/** The value closed with its host: the wait ends with `error` (`released/closed`). */
	closed(error: ChordError): void;
}

/** A usable start of a value: a composition, or a failure with a last good one. */
type Usable<T> =
	| { readonly kind: "value"; readonly value: T }
	| { readonly kind: "failed"; readonly error: unknown; readonly last: { readonly value: T } };

/**
 * Whether a value's start is usable: a composition, or a failure with a last good one. The one predicate of whether a
 * registry has a value (`host.registry` waits for it, `host.usableRegistry` answers it, waiters are woken by it).
 */
export function usable<T>(start: NativeStart<T>): start is Usable<T> {
	return start.kind === "value" || start.last !== undefined;
}

const USABLE = { kind: "usable" } as const;

/** Whether two failures say the same: the same error, or ChordErrors alike (a version mismatch is made per read). */
function sameError(a: unknown, b: unknown): boolean {
	if (a === b) return true;
	return isChordError(a) && isChordError(b) && a.code === b.code && a.reason === b.reason && a.message === b.message;
}

/**
 * The last good mapping for an older version, the composition it was made from and that composition's table; dropped
 * when an input of that table leaves (decision 5) or the provider is replaced.
 */
type Mapped = {
	readonly from: unknown;
	/** The adapter it was made with. */
	readonly map: (current: never) => unknown;
	readonly value: unknown;
	readonly table: Built;
};

/**
 * A failed mapping of composition `from` by `map` (its error's stack text), until another composition or adapter maps,
 * or an input of the composition's table leaves.
 */
type MapFailure = {
	readonly from: unknown;
	readonly map: (current: never) => unknown;
	readonly error: unknown;
	readonly table: Built;
};

/**
 * Where a value's registry stands for it: on the host, or closed with the host (its last start kept, the record let
 * go, so a value an app keeps keeps no closed host).
 */
type Registered =
	| { readonly kind: "open"; readonly record: RegistryRecord }
	| { readonly kind: "closed"; readonly last: NativeStart<unknown> };

/** One version's view of a registry's composed value. */
export class RegistryValueSource extends FollowedSource<unknown> {
	readonly name: string;
	readonly version: number;
	#registered: Registered;
	/** Its readers, each a token of its own (one object may read twice), until released. */
	readonly #readers = new Set<object>();
	/** Its waiters, each a token of its own, until released. */
	readonly #waiters = new Set<{ readonly waiter: RegistryWaiter }>();
	/**
	 * What its waiters were last told: usable (a value, or a failure with a last good one), or the error it has none
	 * for; a change wakes them.
	 */
	#told: { readonly kind: "usable" } | { readonly kind: "failed"; readonly error: unknown } | undefined;
	#mapped: Mapped | undefined;
	/**
	 * An input left since its waiters were last told: the next start tells them its failure again though it reads the
	 * same, so none keeps an error of retired code (its cause may hold it).
	 */
	#retold = false;
	#mapFailure: MapFailure | undefined;
	/** A mapping failure episode is open (reported once): kept apart from the failure, which goes with its inputs. */
	#mapFailing = false;
	/** The contributions of this value to registries (`self.contribute(B, self.registry(A))`), told of a retirement. */
	readonly #contributions = new Set<RegistryContribution>();

	constructor(record: RegistryRecord, version: number, batch: Batch) {
		super(batch);
		this.name = record.name;
		this.version = version;
		this.#registered = { kind: "open", record };
	}

	/** The composition (or its mapping) at its last good value; throws the failure when there is none. */
	get value(): unknown {
		const start = this.start();
		if (start.kind === "value") return start.value;
		if (start.last === undefined) throw start.error;
		return start.last.value;
	}

	/**
	 * Its composition (mapped for an older version), composed now if its table changed; a change of whether it is
	 * usable, or of its failure while it is not, wakes its waiters.
	 */
	override start(): NativeStart<unknown> {
		const registered = this.#registered;
		if (registered.kind === "closed") return registered.last;
		const start = this.#start(registered.record);
		if (this.#waiters.size > 0) this.#tell(start, registered.record);
		return start;
	}

	/** Its composition (or mapping) now; throws while it is failed, though `.value` keeps the last good one. */
	override current(): unknown {
		const start = this.start();
		if (start.kind === "failed") throw start.error;
		return start.value;
	}

	/** Followed while someone watches or observes it, and while waiters wait on it. */
	override get watched(): boolean {
		return super.watched || this.#waiters.size > 0;
	}

	/** Registers a reader (an attempt that declared it) until the returned release: its mapping is kept meanwhile. */
	read(): () => void {
		const token = {};
		this.#readers.add(token);
		return () => {
			this.#readers.delete(token);
			if (this.#readers.size === 0 && !super.watched) this.#dropMapping();
		};
	}

	/**
	 * Registers `waiter` (a parked attempt's object, a waiting `host.registry`) until the returned release: it is told
	 * of every change of whether this value is usable (inside the batch that made it: it only records).
	 */
	wait(waiter: RegistryWaiter): () => void {
		const token = { waiter };
		if (this.#waiters.size === 0) this.#told = undefined;
		this.#waiters.add(token);
		return () => {
			this.#waiters.delete(token);
			if (this.#waiters.size > 0) return;
			this.#told = undefined;
			const registered = this.#registered;
			if (registered.kind === "open") registered.record.clock.stop(this);
		};
	}

	/** The registry's table changed (inside a batch): its dependents are marked, its followers get the next frame. */
	recomposed(): void {
		this.changed();
	}

	/**
	 * The registry's provider came, went or was replaced (inside a batch): the old adapter's mapping and its failure
	 * go, a new episode of mapping failures starts, its waiters are told its failure again (`#tell`), and its
	 * dependents are marked. The registries it is contributed to are walked by the record (`RegistryRecord.retire`).
	 */
	providerChanged(): void {
		this.#mapped = undefined;
		this.#mapFailure = undefined;
		this.#mapFailing = false;
		this.#retold = true;
		this.changed();
	}

	/**
	 * An input left (inside a batch): the mapping and the mapping failure made from a table that used it go, its waiters
	 * are told its failure again (`#tell`), and the registries it is contributed to drop the entries made of it and walk
	 * on. Whether something was dropped here (the record marks this value then).
	 */
	retire(retired: Retired, visited: Set<RegistryRecord>): boolean {
		let dropped = false;
		if (this.#mapped !== undefined && retired(this.#mapped.table)) {
			this.#mapped = undefined;
			dropped = true;
		}
		if (this.#mapFailure !== undefined && retired(this.#mapFailure.table)) {
			this.#mapFailure = undefined;
			dropped = true;
		}
		this.#retold = true;
		// A copy: a walk may end a contributor, which stops following this value.
		for (const contribution of [...this.#contributions]) contribution.retire(retired, visited);
		return dropped;
	}

	/**
	 * Its value now with the table it was derived from (a registry-value contribution's entry keeps both); throws while
	 * it is failed, as `current()`. No table once its host closed.
	 */
	composed(): { readonly value: unknown; readonly table: Built | undefined } {
		const value = this.current();
		const registered = this.#registered;
		if (registered.kind === "closed") return { value, table: undefined };
		const { record } = registered;
		return { value, table: record.providedVersion === this.version ? record.composedTable : this.#mapped?.table };
	}

	/** `contribution` (to another registry) follows this value: it is told when an input of what it read leaves. */
	contributedAs(contribution: RegistryContribution): void {
		this.#contributions.add(contribution);
	}

	/** `contribution` stopped following this value. */
	uncontributedAs(contribution: RegistryContribution): void {
		this.#contributions.delete(contribution);
	}

	/**
	 * The registry's table changed again while not composed since (inside a batch): its dependents are marked already
	 * (none read it meanwhile, or it would be composed); its followers get the next frame. Marking stops here, so a
	 * cycle of registries through their values ends.
	 */
	relisted(): void {
		this.list();
	}

	/** The host closed: its watches and observers end, its readers and mapping go; it keeps its last start only. */
	close(): void {
		const registered = this.#registered;
		let last: NativeStart<unknown>;
		try {
			last = this.start();
		} catch (error) {
			last = { kind: "failed", error, last: undefined };
		}
		// Kept for as long as the app keeps this value: a failure as an inert copy (nothing of the host or the code behind
		// the throw), a last good value without the composition record it came in.
		if (last.kind === "failed") {
			last = {
				kind: "failed",
				error: keptError(last.error),
				last: last.last === undefined ? undefined : { value: last.last.value },
			};
		}
		// After the last start, which a waiter put on the clock again.
		if (registered.kind === "open") registered.record.clock.stop(this);
		this.#registered = { kind: "closed", last };
		this.#readers.clear();
		const waiters = [...this.#waiters];
		this.#waiters.clear();
		const error = new ChordError({ code: "released", reason: "closed", message: `registry ${this.name}: closed` });
		for (const { waiter } of waiters) waiter.closed(error);
		this.#told = undefined;
		this.#dropMapping();
		this.end();
	}

	/** Nobody follows it: without readers, its mapping goes (computed again on the next read). */
	protected override unfollowed(): void {
		if (this.#readers.size === 0) this.#dropMapping();
	}

	/**
	 * Wakes the waiters when `start` says something else than they were told (by usability, then by the error), and once
	 * after an input left even when its failure reads the same (`#retold`), so no wait keeps an error of retired code;
	 * while it is not usable, the wait is on its host's clock (`record.clock`), with the latest error.
	 */
	#tell(start: NativeStart<unknown>, record: RegistryRecord): void {
		const told = this.#told;
		const retold = this.#retold;
		this.#retold = false;
		if (usable(start)) {
			if (told?.kind === "usable") return;
			this.#told = USABLE;
			record.clock.stop(this);
		} else {
			if (told?.kind === "failed" && !retold && sameError(told.error, start.error)) return;
			this.#told = { kind: "failed", error: keptError(start.error) };
			const label = `registry ${this.name}`;
			const error = asChordError(start.error, label);
			if (told?.kind === "failed") record.clock.failed(this, error);
			else record.clock.start(this, label, error);
		}
		// The first start of a wait wakes nobody: the waiter reads it itself.
		if (told === undefined) return;
		for (const { waiter } of this.#waiters) waiter.dependencyMoved();
	}

	/** Nobody needs the mapping now: it goes, and a later failure starts a new episode. */
	#dropMapping(): void {
		this.#mapped = undefined;
		this.#mapFailure = undefined;
		this.#mapFailing = false;
	}

	#start(record: RegistryRecord): NativeStart<unknown> {
		const provided = record.providedVersion;
		if (provided === undefined || provided === this.version) return record.start();
		const map = provided > this.version ? record.valueAdapter(this.version) : undefined;
		if (map === undefined) {
			const message = `registry ${this.name}: version ${this.version} is not served here (version ${provided} is)`;
			return { kind: "failed", error: new ChordError({ code: "contract_mismatch", message }), last: undefined };
		}
		return this.#mappedStart(record, record.start(), map);
	}

	/**
	 * The composition `current` mapped back with `map`, once per composition; a throwing mapping fails this version
	 * only (reported once per episode, kept as its stack text), keeping its last good mapping until an input of its
	 * composition's table leaves or the provider changes; a composition mapped before heals it.
	 */
	#mappedStart(
		record: RegistryRecord,
		current: NativeStart<unknown>,
		map: (current: never) => unknown,
	): NativeStart<unknown> {
		if (current.kind === "failed" && current.last === undefined) return current;
		const from = current.kind === "value" ? current.value : current.last!.value;
		// Either is the good composition, so it has a table.
		const table = record.composedTable!;
		// `undefined` is a composition too: the records, not their fields, say whether there is one.
		const mapped = this.#mapped;
		const failure = this.#mapFailure;
		if (mapped !== undefined && mapped.from === from && mapped.map === map) {
			this.#mapFailure = undefined;
			this.#mapFailing = false;
		} else if (failure === undefined || failure.from !== from || failure.map !== map) {
			try {
				const value = record.adapt(() => map(from as never));
				this.#mapped = { from, map, value, table };
				this.#mapFailure = undefined;
				this.#mapFailing = false;
			} catch (error) {
				// Kept as this version's failure: an inert copy; the report gets the error itself.
				const kept = keptError(error);
				if (!this.#mapFailing) record.failed(handedOut(error));
				this.#mapFailing = true;
				this.#mapFailure = { from, map, error: kept, table };
			}
		}
		const last = this.#mapped === undefined ? undefined : { value: this.#mapped.value };
		if (this.#mapFailure !== undefined) return { kind: "failed", error: this.#mapFailure.error, last };
		if (current.kind === "failed") return { kind: "failed", error: current.error, last };
		return { kind: "value", value: last!.value };
	}
}
