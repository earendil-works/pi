// Replicas (§7, §22): a state member of a remote reference on the consumer, built from the snapshot and then changed
// by the provider's ops, decoded with the member's own Delta decoder and applied without validation or copy
// (`applyImmutable` shares structure); replaced by the snapshot of each re-hold.

import type { Context } from "../context/index.ts";
import { ChordError } from "../data/index.ts";
import { keptError } from "../data/internal.ts";
import { applyImmutable, type Decoder, decoder, type Op } from "../delta/index.ts";
import type { JsonValue } from "../json.ts";
import { type Batch, NONE_START, Source, type WatchStart } from "../state/internal.ts";

/**
 * Where a replica stands: a value, a failed member (reads throw; the provider's member failed, or a new binding
 * lacks it, and either may come back; `last` is its last good value, `undefined` when it had none), none (a followed
 * member its references do not follow, or whose fresh start has not arrived: reads throw `not_ready`, ERNDL-1242), or
 * ended with its reference.
 */
type ReplicaState =
	| { readonly kind: "value"; readonly value: JsonValue }
	| { readonly kind: "failed"; readonly error: unknown; readonly last: JsonValue | undefined }
	| { readonly kind: "none" }
	| { readonly kind: "ended"; readonly error: ChordError };

/** A member as a snapshot has it: a value, failed, or none (a followed member not sent, ERNDL-1242). */
export type MemberSnapshot =
	| { readonly kind: "value"; readonly value: JsonValue }
	| { readonly kind: "failed"; readonly error: unknown }
	| { readonly kind: "none" };

/** A followed member with no value here (ERNDL-1242). */
export const NO_SNAPSHOT: MemberSnapshot = { kind: "none" };

const NONE: ReplicaState = { kind: "none" };

const NO_OPS: readonly Op[] = [];

/** What a fork is made with before it takes its original's state. */
const FORKED: MemberSnapshot = { kind: "value", value: null };

/** One state member of a hold, as the consumer reads and watches it; changed only inside the consumer's batch. */
export class Replica extends Source {
	#state: ReplicaState;
	/**
	 * The member's decoder, started with the snapshot as the provider's encoder was; a new one per snapshot. Made by the
	 * first change after it (a fresh decoder has no state): a member that never changes (a constant) keeps none, 0.3 KiB
	 * per replica (its paths' map and closure).
	 */
	#decoder: Decoder | undefined;
	/** The ops of the current batch's frame, and whether the provider's document was retired in it. */
	#ops = NO_OPS;
	#retired = false;
	/** A retirement that reached it while failed: its next value carries the flag. */
	#retiredWhileFailed = false;
	/**
	 * How many values it took (its first value included): a reference joining a shared remote object sees a member it
	 * found failed or missing once this passes the count it found (decision "References share one wire hold").
	 */
	#generation: number;

	constructor(batch: Batch, state: MemberSnapshot) {
		super(batch);
		this.#state =
			state.kind === "failed" ? { kind: "failed", error: keptError(state.error), last: undefined } : state;
		this.#generation = state.kind === "value" ? 1 : 0;
	}

	/** Whether it has no value because its member is followed and not sent (`none`, ERNDL-1242). */
	get empty(): boolean {
		return this.#state.kind === "none";
	}

	/** How many values it took: one per adoption (a snapshot's, a change's, a recovery's). */
	get generation(): number {
		return this.#generation;
	}

	/**
	 * A copy of it for another remote object of the same reference (a private retry after `too_large/part`): its state,
	 * last good value and count, no decoder yet (that object's next snapshot resets it).
	 */
	fork(batch: Batch): Replica {
		const fork = new Replica(batch, FORKED);
		fork.#state = this.#state;
		fork.#generation = this.#generation;
		return fork;
	}

	get value(): JsonValue {
		const state = this.#state;
		if (state.kind === "value") return state.value;
		if (state.kind === "none") throw notSent();
		throw state.error;
	}

	/** Whether its reference ended: reads throw the reference's error, and its watches ended. */
	override get ended(): boolean {
		return this.#state.kind === "ended";
	}

	/**
	 * Its value; while failed its failure and last good value; `none` while it has neither; ended, its reference's error
	 * with nothing to start at.
	 */
	start(): WatchStart {
		const state = this.#state;
		if (state.kind === "value" || state.kind === "failed") return state;
		if (state.kind === "none") return NONE_START;
		return { kind: "failed", error: state.error, last: undefined };
	}

	/**
	 * The value `wire` (this member's wire ops from one state part) makes, and its ops; changes nothing yet. Throws on
	 * ops that do not fit (a protocol error): an ended member's, and a failed member's other than its recovery, which
	 * the provider sends as `[["r", value]]`.
	 */
	decode(wire: unknown): { readonly value: JsonValue; readonly ops: readonly Op[] } {
		// Trust boundary: fresh JSON from the link; Delta's decoder checks each op.
		if (!Array.isArray(wire)) throw new Error("part: a member's changes are a list of ops");
		this.#decoder ??= decoder();
		const ops = this.#decoder.decode(wire);
		const state = this.#state;
		if (state.kind === "ended") throw state.error;
		if (state.kind === "value") return { value: applyImmutable(state.value, ops), ops };
		if (ops[0]?.[0] !== "r") throw new Error("part: a failed or fresh member starts with a root replacement");
		return { value: applyImmutable(null, ops), ops };
	}

	/**
	 * A fresh start of its member (ERNDL-1242: its provider started following it again, with a new encoder): a new
	 * decoder from here; its ops must begin with a root replacement, or its failure follows.
	 */
	restart(): void {
		this.#decoder = decoder();
	}

	/**
	 * Its references follow its member no more and its provider was told so (ERNDL-1242), in the current batch: its
	 * value, decoder and the frame it had queued go, what still arrives for it is dropped until a fresh start; derives
	 * over it are marked.
	 */
	vacate(): void {
		const state = this.#state;
		if (state.kind === "ended" || state.kind === "none") return;
		this.#state = NONE;
		// Memory only (its paths' map): nothing decodes until a fresh start, which makes a new decoder.
		this.#decoder = undefined;
		this.#ops = NO_OPS;
		this.#retired = false;
		this.#retiredWhileFailed = false;
		this.dependents.invalidate();
	}

	/**
	 * Adopts the member's new value, the ops that made it and whether the provider's document was retired, in the
	 * current batch (one adoption per member and batch). The ops and the flag are kept for the batch's frame only while
	 * something watches it: nothing else delivers them, and a root replacement would keep the whole value twice.
	 */
	adopt(value: JsonValue, ops: readonly Op[], retired: boolean): void {
		const flagged = retired || this.#retiredWhileFailed;
		this.#state = { kind: "value", value };
		this.#generation++;
		if (this.watched) {
			this.#ops = ops;
			this.#retired = flagged;
		}
		this.#retiredWhileFailed = false;
		this.changed();
		if (flagged) this.retiredInBatch();
	}

	/**
	 * The provider's document was retired with no ops for this member (a derive whose value stayed, rule 21), in the
	 * current batch: the flag alone; while failed it waits for the next value (a failed member's value is never read).
	 */
	retireAlone(): void {
		const state = this.#state;
		if (state.kind === "value") this.adopt(state.value, NO_OPS, true);
		else if (state.kind === "failed") this.#retiredWhileFailed = true;
	}

	/**
	 * A re-hold's snapshot of the member, in the batch that applies it, with a fresh decoder (the provider's encoder
	 * starts anew with it): a value is one frame `[["r", value]]`, a failed member fails.
	 */
	reset(state: MemberSnapshot): void {
		this.#decoder = undefined;
		if (state.kind === "failed") this.fail(state.error);
		else if (state.kind === "none") this.vacate();
		else this.adopt(state.value, [["r", state.value]], false);
	}

	/**
	 * The provider's member failed, in the batch that applies it: reads throw `error`, watches get one failure call and
	 * stay open, derives over it fail; its recovery is `[["r", value]]`.
	 */
	fail(error: unknown): void {
		const state = this.#state;
		const last = state.kind === "value" ? state.value : state.kind === "failed" ? state.last : undefined;
		this.#state = { kind: "failed", error: keptError(error), last };
		// Failed already: its watches and derives have the failure (one call per failure episode).
		if (state.kind !== "failed") this.changed();
	}

	deliver(context: Context): void {
		const state = this.#state;
		if (state.kind === "failed") this.failWatches(state.error, context);
		else if (state.kind === "value") this.publish(state.value, this.#ops, this.#retired, context);
		else if (state.kind === "ended") this.endWatches();
		this.#ops = NO_OPS;
		this.#retired = false;
	}

	/**
	 * The member is not in a new binding (not granted), in the batch that binds it: as a failure (`fail`) with
	 * `error`; a later binding that has it brings it back (`reset`), as on the provider's host.
	 */
	vanish(error: ChordError): void {
		this.fail(error);
	}

	/** Its reference ended (outside a batch): reads throw `error`, watches end `ended`. */
	end(error: ChordError): void {
		this.#state = { kind: "ended", error };
		this.endWatches();
	}
}

/** What a read of a followed member not sent throws: `not_ready` until it is followed and its value arrived. */
function notSent(): ChordError {
	return new ChordError({
		code: "not_ready",
		message: "a followed member has a value only while something follows it",
	});
}
