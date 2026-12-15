// Framed sources: a JSON source whose owner sets its value whole (a live query's rows), or with the ops that make it of
// the value before (a list changed by splices), one frame per batch as the diff from the value its watches had or the
// ops its changes said, however often the batch changed it; it may fail and recover, as a derive does (design §11).

import { BACKGROUND_CONTEXT, type Context } from "../context/index.ts";
import { ChordError } from "../data/index.ts";
import { handedOut, keptError } from "../data/internal.ts";
import { diffRevisions, type Op } from "../delta/index.ts";
import type { JsonValue } from "../json.ts";
import type { Batch } from "./batch.ts";
import { NONE_START, Source, type WatchStart } from "./watchable.ts";

/** Who a framed source belongs to: named in errors, and told its failures after its first value (once per episode). */
export type FramedOwner = {
	readonly label: string;
	report(error: unknown): void;
};

/**
 * Who runs a framed source while something follows it (ERNDL-1242): its reader, once its attempt armed it; each is
 * called a microtask after its followers changed, `resume` when something follows it then, else `pause` (both do
 * nothing when it already reads, or is paused).
 */
export interface Demand {
	resume(): void;
	pause(): void;
}

/**
 * Where a framed source stands: before its first value, with a value, failed (its last good value kept for a watch
 * opened meanwhile), or detached (its owner ended).
 */
type FramedState =
	| { readonly kind: "loading" }
	| { readonly kind: "value"; readonly value: JsonValue }
	| { readonly kind: "failed"; readonly error: unknown; readonly last: JsonValue | undefined }
	| { readonly kind: "detached"; readonly error: unknown };

/** What its watches had: no value, so its next value replaces the value whole and a failure is told. */
const NO_VALUE: unique symbol = Symbol("no value");

/** What its watches had: a failure they were told, so its next value replaces the value whole and a failure is not. */
const TOLD: unique symbol = Symbol("told");

/**
 * What its watches had: a failure they were told with no last good value (nothing a watch could start at), as `TOLD`;
 * a last value the batch gave it is a start a watch waiting to open is told of (ERNDL-1797).
 */
const TOLD_NO_LAST: unique symbol = Symbol("told, no last value");

/**
 * A source its subclass feeds with `set` and `failWith`, inside a batch, as often as it likes: the batch delivers one
 * frame, of the state it ended in. A failure makes it a failed member (as a throwing derive): its watches get one
 * failure call, its owner one report per failure episode; the next value replaces the value whole (`[["r", value]]`).
 */
export abstract class FramedSource extends Source {
	readonly #owner: FramedOwner;
	#state: FramedState = { kind: "loading" };
	/**
	 * The value its watches have, kept from its first change in a batch to that batch's frame; `undefined`: not listed
	 * in the batch.
	 */
	#framed: JsonValue | typeof NO_VALUE | typeof TOLD | typeof TOLD_NO_LAST | undefined;
	/**
	 * The ops from `#framed` to the value now, while every change of the batch said its ops (`update`); `undefined`:
	 * the frame diffs the two values.
	 */
	#ops: Op[] | undefined;
	/** Set from a failure until the next value: a failure episode is reported once. */
	#failing = false;
	/**
	 * Who resumes and pauses it with its followers, once armed, and whether a check of its followers is queued
	 * (`#queueCheck`); one field, made when armed (a source of an object without followed members never is).
	 */
	#demand: { readonly reader: Demand; checking: boolean } | undefined;

	constructor(batch: Batch, owner: FramedOwner) {
		super(batch);
		this.#owner = owner;
	}

	/** Whether it has a value. */
	get ready(): boolean {
		return this.#state.kind === "value";
	}

	/** Its failure while it is failed; `undefined` with a value, before its first one and once detached. */
	get failure(): { readonly error: unknown } | undefined {
		return this.#state.kind === "failed" ? this.#state : undefined;
	}

	get value(): JsonValue {
		const state = this.#state;
		if (state.kind === "value") return state.value;
		throw state.kind === "loading" ? this.#notReady() : state.error;
	}

	/** Whether its owner ended (detached): reads throw the owner's error, and its watches ended. */
	override get ended(): boolean {
		return this.#state.kind === "detached";
	}

	/**
	 * Its value; while failed its failure and last good value; `none` before its first; detached, its owner's error with
	 * nothing to start at.
	 */
	override start(): WatchStart {
		const state = this.#state;
		if (state.kind === "value" || state.kind === "failed") return state;
		if (state.kind === "loading") return NONE_START;
		return { kind: "failed", error: state.error, last: undefined };
	}

	#notReady(): ChordError {
		return new ChordError({ code: "not_ready", message: `${this.#owner.label}: read before its first value` });
	}

	/**
	 * From now on `demand` runs it while something follows it (checked a microtask later: resumed when followed then,
	 * else paused).
	 */
	arm(demand: Demand): void {
		this.#demand = { reader: demand, checking: false };
		this.#queueCheck(this.#demand);
	}

	protected override followed(): void {
		if (this.#demand !== undefined) this.#queueCheck(this.#demand);
	}

	protected override unfollowed(): void {
		if (this.#demand !== undefined) this.#queueCheck(this.#demand);
	}

	/**
	 * A microtask later (outside the batch or delivery that changed its followers), it is resumed when something follows
	 * it, else paused: unfollow and follow in one turn keep its read, one check however often it flips meanwhile.
	 */
	#queueCheck(demand: { readonly reader: Demand; checking: boolean }): void {
		if (demand.checking) return;
		demand.checking = true;
		queueMicrotask(() => {
			demand.checking = false;
			if (this.#state.kind === "detached") return;
			if (this.followers > 0) demand.reader.resume();
			// In a batch of its own: the derives and readers that read it are marked, and run their checks, there.
			else this.batch.within(() => demand.reader.pause(), BACKGROUND_CONTEXT);
		});
	}

	/**
	 * Its reader paused: it lets go of its value and is `loading` again (reads throw `not_ready`), its failure episode
	 * ends; the derives that read it are marked. Nothing follows it, so nothing is listed for a frame.
	 */
	protected vacate(): void {
		if (this.#state.kind === "detached") return;
		this.#state = { kind: "loading" };
		this.#framed = undefined;
		this.#ops = undefined;
		this.#failing = false;
		this.dependents.invalidate();
	}

	/** Its next failure is not reported: whoever awaits its first value reports that failure itself. */
	protected quiet(): void {
		this.#failing = true;
	}

	/** Takes `value`, inside a batch: listed for the batch's frame when watched, its dependents marked. */
	protected set(value: JsonValue): void {
		if (this.#state.kind === "detached") return;
		this.#failing = false;
		this.#change({ kind: "value", value });
		this.#ops = undefined;
	}

	/**
	 * Takes `value`, which `ops` make of its value now, inside a batch: the frame sends the ops of the batch's changes
	 * instead of diffing (no walk of the value). After a failure, or a `set` in the batch, the frame is made as for
	 * `set`.
	 */
	protected update(value: JsonValue, ops: readonly Op[]): void {
		const state = this.#state;
		if (state.kind === "detached") return;
		this.#failing = false;
		const changedInBatch = this.#framed !== undefined;
		const allSaidOps = state.kind === "value" && (!changedInBatch || this.#ops !== undefined);
		this.#change({ kind: "value", value });
		if (this.#framed === undefined || !allSaidOps) this.#ops = undefined;
		// Its own list from the batch's first change on: the later ones push onto it.
		else if (changedInBatch) for (const op of ops) this.#ops!.push(op);
		else this.#ops = [...ops];
	}

	/** Fails with `error`, inside a batch, keeping its last good value for a watch opened meanwhile. */
	protected failWith(error: unknown): void {
		const state = this.#state;
		if (state.kind === "detached") return;
		if (!this.#failing) this.#owner.report(handedOut(error));
		this.#failing = true;
		const last = state.kind === "value" ? state.value : state.kind === "failed" ? state.last : undefined;
		// Kept as its state, every failure of the episode: an inert copy.
		this.#change({ kind: "failed", error: keptError(error), last });
		this.#ops = undefined;
	}

	/**
	 * Delivers the batch's one frame, of the state the batch left: the ops its changes said, else the diff from the
	 * value its watches had before the batch, or one failure call unless they were told one already (a first failure
	 * reaches watchers waiting for a first outcome, ERNDL-1242); told one with no last value, a failure that gained one in
	 * the batch (a value and a failure in one batch) tells a watch waiting to open that it can (ERNDL-1797).
	 */
	deliver(context: Context): void {
		const before = this.#framed;
		const said = this.#ops;
		this.#framed = undefined;
		this.#ops = undefined;
		const state = this.#state;
		if (state.kind === "value") {
			// Listed by a change, so `before` was kept (a detach in the batch leaves no value).
			const after = state.value;
			const ops: readonly Op[] =
				before === NO_VALUE || before === TOLD || before === TOLD_NO_LAST
					? [["r", after]]
					: (said ?? this.#diff(before!, after));
			if (ops.length > 0) this.publish(after, ops, false, context);
			return;
		}
		if (state.kind !== "failed") return;
		if (before === TOLD_NO_LAST) {
			if (state.last !== undefined) this.tellRecheck();
		} else if (before !== TOLD) this.failWatches(state.error, context);
	}

	/**
	 * The ops from `before` to `after`: the ones a frame of this commit made already for these two values when there
	 * are some (the sources a shared read feeds, `store/shared-read.ts`, all go from the same value to the same next
	 * one in one batch, which is diffed once).
	 */
	#diff(before: JsonValue, after: JsonValue): readonly Op[] {
		// A primitive (a count) diffs at once.
		if (typeof before !== "object" || before === null) return diffRevisions(before, after);
		const diffs = this.batch.diffs;
		const made = diffs.get(before);
		if (made?.after === after) return made.ops;
		const ops = diffRevisions(before, after);
		diffs.set(before, { after, ops });
		return ops;
	}

	/** Its owner ended: reads throw `error`, its watches end `ended`. */
	protected end(error: Error): void {
		this.#state = { kind: "detached", error };
		this.#framed = undefined;
		this.#ops = undefined;
		this.endWatches();
	}

	/**
	 * Its state becomes `next` in the batch running now. The first change of a batch lists it for that batch's frame
	 * and keeps what its watches have, which the frame diffs from; a later one lists nothing (a source listed twice
	 * delivers twice: two frames of one member in one commit, which a link refuses). Every change marks its
	 * dependents: one may have read the value since the last.
	 */
	#change(next: FramedState): void {
		if (this.watched && this.#framed === undefined) {
			const state = this.#state;
			if (state.kind === "value") this.#framed = state.value;
			else if (state.kind === "failed") this.#framed = state.last === undefined ? TOLD_NO_LAST : TOLD;
			else this.#framed = NO_VALUE;
			this.batch.changed(this);
		}
		this.#state = next;
		this.dependents.invalidate();
	}
}
