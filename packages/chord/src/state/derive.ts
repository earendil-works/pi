// Derives (§12): values computed from watchables, pulled when read and marked dirty by commits; and `mapShared`, which
// keeps unchanged elements identical so a derive's diff stays cheap.

import type { Context } from "../context/index.ts";
import { handedOut, keptError } from "../data/internal.ts";
import { diffRevisions, type Op } from "../delta/index.ts";
import type { JsonValue } from "../json.ts";
import type { Batch } from "./batch.ts";
import { NativeSource } from "./native-source.ts";
import { type Constant, type Dependent, Source, type WatchStart } from "./watchable.ts";

/** A JSON watchable as Chord follows it (a state member, a JSON derive source): a source, or a constant. */
export type DeriveSource = Source | Constant;

/** What a derive reads: a JSON source or constant, or a native source (a `writable`, a registry value, `ref.state`). */
export type DeriveInput = DeriveSource | NativeSource;

/**
 * Where a derive stands. `dirty`: a source changed since the last compute (or there was none); `value`: computed. A
 * failed derive (its compute threw) throws its error until a source it reads changes or is re-bound, then recomputes
 * (self-healing, design §11); a detached one (its object ended) throws its object's error for good.
 */
type DeriveState =
	| { readonly kind: "dirty" }
	| { readonly kind: "value"; readonly value: JsonValue }
	| { readonly kind: "failed"; readonly error: unknown }
	/** A source has no value (`none`: nothing follows it yet, ERNDL-1242): no failure, nothing reported. */
	| { readonly kind: "none"; readonly error: unknown }
	| { readonly kind: "detached"; readonly error: unknown };

const DIRTY: DeriveState = { kind: "dirty" };

const NO_OPS: readonly Op[] = [];

/** No sources: before a derive is attached and once it is detached. */
const NO_SOURCES: readonly DeriveInput[] = [];

/** What its watches had: no value, so its next value frame replaces the value whole and a failure is told. */
const NO_VALUE: unique symbol = Symbol("no value");

/** What its watches had: a failure they were told, so its next value replaces the value whole and a failure is not. */
const TOLD: unique symbol = Symbol("told");

/**
 * What its watches had: a failure they were told with no last good value (nothing a watch could start at), as `TOLD`;
 * a last value the batch gave it is a start a watch waiting to open is told of (ERNDL-1797).
 */
const TOLD_NO_LAST: unique symbol = Symbol("told, no last value");

/**
 * A derive: `compute` over its sources' values, recomputed on read when dirty, so each compute runs at most once per
 * batch and after its sources. A commit only marks it; the batch recomputes it only when something watched depends on
 * it.
 */
export class Derive extends Source implements Dependent {
	readonly #compute: (values: readonly unknown[]) => JsonValue;
	/** The sources as declared, until `attach` resolves them. */
	#declared: readonly unknown[] | undefined;
	#sources: readonly DeriveInput[] = NO_SOURCES;
	#state: DeriveState = DIRTY;
	/**
	 * The value this derive's watches have, kept from its first marking in a batch to that batch's frame; `undefined`:
	 * not listed in the batch.
	 */
	#framed: JsonValue | typeof NO_VALUE | typeof TOLD | typeof TOLD_NO_LAST | undefined;
	/** Whether a source's document was retired in the current batch while this derive is watched (rule 21). */
	#retired = false;
	/** Reports a failure of its compute to its owner (`attach`); once per failure episode, which a value ends. */
	#report: ((error: unknown) => void) | undefined;
	#failing = false;
	/** Its last good value, which a watch opened while it is failed starts at (`NO_VALUE` before the first). */
	#good: JsonValue | typeof NO_VALUE = NO_VALUE;

	constructor(sources: readonly unknown[], compute: (values: readonly unknown[]) => JsonValue, batch: Batch) {
		super(batch);
		this.#declared = sources;
		this.#compute = compute;
	}

	get value(): JsonValue {
		const state = this.#state;
		if (state.kind === "value") return state.value;
		if (state.kind === "dirty") return this.#recompute();
		throw state.error;
	}

	/** Whether its object ended (detached): reads throw the object's error, and its watches ended. */
	override get ended(): boolean {
		return this.#state.kind === "detached";
	}

	/**
	 * Its value; while failed its failure and last good value; `none` while a source has none; detached, its object's
	 * error with nothing to start at.
	 */
	start(): WatchStart {
		try {
			void this.value;
		} catch (thrown) {
			const state = this.#state;
			if (state.kind === "none") return state;
			// Its stored failure (an inert copy), never the error the read threw: whoever starts from it keeps it.
			const error = state.kind === "failed" || state.kind === "detached" ? state.error : keptError(thrown);
			const last = state.kind === "failed" && this.#good !== NO_VALUE ? this.#good : undefined;
			return { kind: "failed", error, last };
		}
		// Computed now: its state is its value, which is a start as it is (no object per start).
		return this.#state as Extract<DeriveState, { readonly kind: "value" }>;
	}

	/**
	 * Starts reading its sources, as `resolve` maps the declared ones (at activation); the first read computes.
	 * `report` gets a throw of its compute, once per failure episode (a value ends it); a failing source's error is its
	 * source's to report.
	 */
	attach(resolve: (source: unknown, index: number) => DeriveInput, report: (error: unknown) => void): void {
		this.#report = report;
		this.#sources = this.#declared!.map(resolve);
		this.#declared = undefined;
		for (const source of this.#sources) {
			if (source instanceof Source || source instanceof NativeSource) source.dependents.add(this);
		}
		if (this.followers > 0) this.followed();
	}

	/** The sources it reads, once attached (the list rule walks them, ERNDL-1242). */
	get sources(): readonly DeriveInput[] {
		return this.#sources;
	}

	/** Its object ended: no source keeps it, its watches end `ended`, reads throw `error` (the object's). */
	detach(error: Error): void {
		if (this.followers > 0) this.unfollowed();
		for (const source of this.#sources) {
			if (source instanceof Source || source instanceof NativeSource) source.dependents.delete(this);
		}
		this.#sources = NO_SOURCES;
		this.#declared = undefined;
		this.#state = { kind: "detached", error: keptError(error) };
		this.#framed = undefined;
		this.endWatches();
	}

	/** Followed (ERNDL-1242): it follows each JSON source it reads, so a paused reader behind it runs. */
	protected override followed(): void {
		const sources = this.#sources;
		// Indexed: an admission's decision is followed for every object, most of it over plain members.
		for (let at = 0; at < sources.length; at++) {
			const source = sources[at];
			if (source instanceof Source) source.follow();
		}
	}

	/**
	 * Nothing follows it: it lets go of its sources (a reader behind it may pause, and marks it when its value goes)
	 * and of the last good value a watch opened while failed would start at.
	 */
	protected override unfollowed(): void {
		const sources = this.#sources;
		for (let at = 0; at < sources.length; at++) {
			const source = sources[at];
			if (source instanceof Source) source.unfollow();
		}
		this.#good = NO_VALUE;
	}

	/**
	 * A source changed: mark this derive and its dependents dirty, flags only; a failed one too, which recomputes on its
	 * next read and heals when its sources give a value it can compute. An already dirty derive has dirty dependents
	 * (every read recomputes its sources first), so marking stops there. A watched derive is listed for the batch's
	 * frame by its first marking in the batch only, which keeps what its watches have: one read between two changes
	 * of a batch (clean again, then marked again) is not listed twice (two frames of one member in one commit, which
	 * a link refuses) and its frame still diffs from the value before the batch.
	 */
	invalidate(): void {
		const state = this.#state;
		if (state.kind === "dirty" || state.kind === "detached") return;
		if (this.watched && this.#framed === undefined) {
			if (state.kind === "value") this.#framed = state.value;
			else if (state.kind === "failed") this.#framed = this.#good === NO_VALUE ? TOLD_NO_LAST : TOLD;
			else this.#framed = NO_VALUE;
			this.batch.changed(this);
		}
		this.#state = DIRTY;
		this.dependents.invalidate();
	}

	/**
	 * A source's document was retired in this batch (`Source.retiredInBatch`): a watched derive's frame carries the
	 * flag, and the derives reading this one are told too.
	 */
	sourceRetired(visited: Set<Dependent>): void {
		// Once per derive per retirement: a diamond of derives is walked in its size, not once per path.
		if (visited.has(this)) return;
		visited.add(this);
		if (this.watched) this.#retired = true;
		this.dependents.sourceRetired(visited);
	}

	/**
	 * Delivers the batch's one frame: the diff from the value its watches had before the batch, a retirement even
	 * without ops (rule 21). A compute that
	 * throws gives one failure call when the watches had a value (one per failure episode), the watches stay open; a
	 * retirement waits for the next value.
	 */
	deliver(context: Context): void {
		const before = this.#framed!;
		const retired = this.#retired;
		this.#framed = undefined;
		let after: JsonValue;
		try {
			after = this.value;
		} catch {
			// A failure its watches were not told yet, also a first one of a derive that never had a value (its
			// subscribers wait for its first outcome); none: nothing to tell. Told one with no last value, a last good
			// value it gained in the batch (a value read mid-batch, then a failure) tells a watch waiting to open that it
			// can (ERNDL-1797).
			const state = this.#state;
			if (state.kind !== "failed") return;
			if (before === TOLD_NO_LAST) {
				if (this.#good !== NO_VALUE) this.tellRecheck();
			} else if (before !== TOLD) {
				// Its watches are told its stored failure (an inert copy), never the error the read threw.
				this.failWatches(state.error, context);
			}
			return;
		}
		this.#retired = false;
		let ops: readonly Op[] = NO_OPS;
		if (after !== before) {
			this.batch.count("chord.derive.diffs");
			ops =
				before === NO_VALUE || before === TOLD || before === TOLD_NO_LAST
					? [["r", after]]
					: diffRevisions(before, after);
		}
		if (ops.length > 0 || retired) this.publish(after, ops, retired, context);
	}

	#recompute(): JsonValue {
		return this.batch.compute(() => {
			this.batch.count("chord.derive.computes");
			let values: unknown[];
			try {
				// A failing source throws its own error here, so a derive over a failed derive fails with the same error.
				values = this.#sources.map((source) => source.value);
			} catch (error) {
				// A source with no value (nothing follows it yet, ERNDL-1242) leaves this derive without one: no failure.
				// Kept as its state: an inert copy (the reader gets the error itself, now).
				const kept = keptError(error);
				this.#state = this.#sourceless() ? { kind: "none", error: kept } : { kind: "failed", error: kept };
				throw error;
			}
			let value: JsonValue;
			try {
				value = this.#compute(values);
			} catch (error) {
				if (!this.#failing) this.#report?.(handedOut(error));
				this.#failing = true;
				// Kept as its state, every failure of the episode: an inert copy (its compute is plugin code).
				this.#state = { kind: "failed", error: keptError(error) };
				throw error;
			}
			this.#failing = false;
			this.#state = { kind: "value", value };
			this.#good = value;
			return value;
		});
	}

	/** Whether a JSON source it reads has no value (its start is `none`); asked only when a source threw. */
	#sourceless(): boolean {
		for (const source of this.#sources) if (source instanceof Source && source.start().kind === "none") return true;
		return false;
	}
}

/**
 * Maps an array calling `f` only for object elements not seen before (by identity), returning the previous result for
 * the others; primitive elements are mapped every time. The cache is weak: dropped elements take their results along.
 */
export function mapShared<E, R extends JsonValue>(f: (element: E) => R): (elements: readonly E[]) => R[] {
	const results = new WeakMap<object, R>();
	return (elements) =>
		elements.map((element) => {
			// The decided rule: identity caching for objects only.
			if (typeof element !== "object" || element === null) return f(element);
			let result = results.get(element);
			if (result === undefined) {
				result = f(element);
				results.set(element, result);
			}
			return result;
		});
}
