// A reference's member as consumers follow it (decision "References are the only indirection", §7): a consumer's
// watches and derives over `ref.member` (or a key of a keyed member) attach here, and this passes them straight through
// to the object instance's own document or derive (its watches and subscribers subscribe there: no extra hop on
// commits, the commit's value and ops by reference). When the reference's target moves to a new instance (or a new
// object of its identity), it moves them and sends one frame, a diff from the last value; while it points at nothing it
// keeps the last value (a pointer, no copy), with one `failed` call when its target failed (none while it loads). When
// its reference ends it keeps what a read gives then (its last state), for the derives that still read it.

import { BACKGROUND_CONTEXT, type Context } from "../context/index.ts";
import { ChordError } from "../data/index.ts";
import { keptError } from "../data/internal.ts";
import { diffRevisions, type Op } from "../delta/index.ts";
import type { JsonValue } from "../json.ts";
import {
	type Batch,
	type Dependent,
	type DeriveSource,
	NONE_START,
	notReady,
	Source,
	type Subscriber,
	type WatchStart,
} from "../state/internal.ts";
import { Watch, type WatchCall, type WatchEnd } from "../watch.ts";

/**
 * Where a reference's source stands: never had a value (`unbound`: reads throw what its reference has instead),
 * following an instance's member, holding its last value while pointing at nothing (`failure` while its target is
 * failed or denied: new watches start with it; `told`: its watches got a failure since that value, so the next is
 * whole), failed (a member its target's live instance lacks (not granted), or its compute threw when it was held: reads
 * throw, `last` is the last good value) or ended with its reference, keeping what a read gave then (`kept`: none when
 * it had no value).
 */
type SourceState =
	| { readonly kind: "unbound" }
	| { readonly kind: "bound"; readonly source: DeriveSource }
	| { readonly kind: "held"; readonly value: JsonValue; readonly failure: unknown; readonly told: boolean }
	| { readonly kind: "failed"; readonly error: unknown; readonly last: JsonValue | undefined }
	| { readonly kind: "ended"; readonly error: ChordError; readonly kept: Kept | undefined };

/**
 * What a read of a member gives, kept once its reference ended (its last state): its value, or the member's own failure
 * (a member not granted, a derive that threw), which reads throw.
 */
export type Kept =
	| { readonly kind: "value"; readonly value: JsonValue }
	| { readonly kind: "failed"; readonly error: unknown };

/** Never had a value, or (a followed member nothing follows) has none now. */
const UNBOUND: SourceState = { kind: "unbound" };

/** A reference owning its sources: what a read of one that never had a value throws. */
export interface SourceOwner {
	none(): ChordError;
}

/**
 * The reference of a followed member's source (ERNDL-1242: `listOf`, `whileFollowed`), told when the member is followed
 * through it (`followed`) and when no longer: over a link its object asks the provider for the member, or stops.
 */
export interface MemberFollows {
	/** The reference's object in errors (the list rule names it). */
	readonly label: string;
	memberFollowed(member: string, followed: boolean): void;
}

/** A followed member's name and its reference, which a source of it tells of its followers. */
export type FollowedMember = { readonly member: string; readonly reference: MemberFollows };

const ENDED: WatchEnd = { kind: "ended" };

/** No failure told: a held value's `failure` while its target loads. */
const NO_FAILURE = undefined;

/** What its watches had before a move: a failure they were told. */
const TOLD: unique symbol = Symbol("told");

/**
 * What its watches had before a move: a failure they were told with no last good value (nothing a watch could start
 * at), as `TOLD`; a move that gives a last value or an end is what a watch waiting to open is told to check (ERNDL-1797).
 */
const TOLD_NO_LAST: unique symbol = Symbol("told, no last value");

/** What its watches had before a move: no value and no failure (they wait for a first outcome). */
const NOTHING: unique symbol = Symbol("nothing");

/** What its watches have before a move: a value, or neither (`TOLD`, `TOLD_NO_LAST`, `NOTHING`). */
type Shown = JsonValue | typeof TOLD | typeof TOLD_NO_LAST | typeof NOTHING;

/** What `#keep` keeps of a followed member nothing follows: nothing (ERNDL-1242). */
const NOTHING_KEPT: WatchStart = NONE_START;

/**
 * One member (or key) of one reference. Bound, it is a dependent of the instance's member (its own dependents are
 * marked with it); its watches and subscribers subscribe to that member itself, so the member's frames reach them as
 * they are, and a derive member stays lazy while nothing follows it; holding or moving moves them.
 */
export class ReferenceSource extends Source implements Dependent {
	#state: SourceState = UNBOUND;
	/**
	 * Its watches and subscribers, each subscribed to the bound member while bound; held, they get nothing. Made by the
	 * first.
	 */
	#passed: Set<Subscriber> | undefined;
	/** What its watches had at a re-bind (`Shown`), until the re-bind's frame. */
	#framed: { readonly shown: Shown } | undefined;
	/** Its reference: what a read throws while it never had a value (its failure, `not_ready`, or `released`). */
	readonly #owner: SourceOwner;
	/**
	 * While its reference has not seen the member (it joined a shared remote object and no value arrived since: decision
	 * "References share one wire hold"), what tells whether it has now; the member's failure then shows no last value.
	 */
	#unseen: (() => boolean) | undefined;
	/**
	 * Its member and reference when that member is followed (ERNDL-1242): it has a value only while something follows it
	 * here, and keeps no last value otherwise; `undefined` for a plain member or a key.
	 */
	readonly #followed: FollowedMember | undefined;

	constructor(batch: Batch, owner: SourceOwner, followed?: FollowedMember) {
		super(batch);
		this.#owner = owner;
		this.#followed = followed;
	}

	/** Whether its member is followed and nothing follows it here: it has no value then (reads throw `not_ready`). */
	get #asleep(): boolean {
		return this.#followed !== undefined && this.followers === 0;
	}

	/** What a read of a followed member nothing follows throws. */
	#notFollowed(): ChordError {
		const message = `${this.#followed!.member}: a followed member has a value only while something follows it`;
		return new ChordError({ code: "not_ready", message });
	}

	/**
	 * Something follows it now: the member it is bound to too, and its reference tells its object of a followed one,
	 * which has a value from now on (its dependents are marked: a derive that found none computes again).
	 */
	protected override followed(): void {
		const state = this.#state;
		if (state.kind === "ended") return;
		if (state.kind === "bound" && state.source instanceof Source) state.source.follow();
		const followed = this.#followed;
		if (followed === undefined) return;
		followed.reference.memberFollowed(followed.member, true);
		this.#availabilityChanged();
	}

	/**
	 * Nothing follows it: it lets go of the member it is bound to; a followed member also of its last value (it has none
	 * while unfollowed, and its dependents are marked), and its reference tells its object.
	 */
	protected override unfollowed(): void {
		const state = this.#state;
		if (state.kind === "ended") return;
		if (state.kind === "bound" && state.source instanceof Source) state.source.unfollow();
		const followed = this.#followed;
		if (followed === undefined) return;
		// Its last value goes; a failure stays (a member its binding lacks still lacks it when followed again).
		if (state.kind === "held") this.#state = UNBOUND;
		else if (state.kind === "failed" && state.last !== undefined) this.#state = { ...state, last: undefined };
		followed.reference.memberFollowed(followed.member, false);
		this.#availabilityChanged();
	}

	/**
	 * A followed member got or lost its value by its followers alone (nothing it reads changed): its dependents are
	 * marked, in a batch of their own as a reader's pause is, so a derive over it never keeps what it found before.
	 */
	#availabilityChanged(): void {
		if (this.dependents.size > 0) this.batch.within(() => this.dependents.invalidate(), BACKGROUND_CONTEXT);
	}

	/** Whether it is a followed member's source (the list rule stops at one: a plain member may not reach it). */
	get followedMember(): FollowedMember | undefined {
		return this.#followed;
	}

	/**
	 * Its reference has not seen the member until `seen` says so: until then a failure of the member it follows shows
	 * no last value (as a fresh failed snapshot), in reads, watches, holds and vanishings alike.
	 */
	unseen(seen: () => boolean): void {
		this.#unseen = seen;
	}

	/**
	 * Whether its reference ended, or the reference's member it forwards to directly did (a re-exposure of an ended
	 * reference, chains too): nothing reaches a watch of it from there, so a watch waiting to open rejects (`#end`).
	 */
	override get ended(): boolean {
		return this.#end !== undefined;
	}

	/**
	 * The end's error of its reference, or of the reference it forwards to directly (`ended`): what a watch with nothing
	 * to open at rejects with, never the member's failure a read keeps. A derive between them is no forwarding: it
	 * computes on the last value and stays live (design §7).
	 */
	get #end(): ChordError | undefined {
		const state = this.#state;
		if (state.kind === "ended") return state.error;
		return state.kind === "bound" && state.source instanceof ReferenceSource ? state.source.#end : undefined;
	}

	/** Whether it never had a value (a watch waits for its reference's values first). */
	get unbound(): boolean {
		return this.#state.kind === "unbound";
	}

	get value(): JsonValue {
		const state = this.#state;
		// Ended: what a read gave then, followed or not.
		if (state.kind === "ended") {
			if (state.kept === undefined) throw state.error;
			return readKept(state.kept);
		}
		if (this.#asleep) throw this.#notFollowed();
		switch (state.kind) {
			case "bound":
				return state.source.value;
			case "held":
				// A derive over a failed reference's member computes on its last value too (owner, G2: A).
				return state.value;
			case "unbound":
				throw this.#owner.none();
		}
		throw state.error;
	}

	/**
	 * What a read gives now, to keep (`Kept`): the bound member's, its held value, its failure, its kept state once
	 * ended; none while it has no value (never had one, or a followed member nothing follows).
	 */
	get kept(): Kept | undefined {
		const state = this.#state;
		if (state.kind === "ended") return state.kept;
		if (state.kind === "unbound" || this.#asleep) return undefined;
		if (state.kind === "bound") return keptOf(state.source);
		return state.kind === "held" ? { kind: "value", value: state.value } : { kind: "failed", error: state.error };
	}

	/**
	 * What a new watch starts at: the bound member's start, the held value (after its failure), or the failure; `none`
	 * while a followed member nothing follows, or before its reference's first value.
	 */
	start(): WatchStart {
		const state = this.#state;
		if (this.#asleep && state.kind !== "ended") return NONE_START;
		switch (state.kind) {
			case "bound":
				return this.#startOf(state.source);
			case "held":
				return state.failure === NO_FAILURE
					? { kind: "value", value: state.value }
					: { kind: "failed", error: state.failure, last: state.value };
			case "failed":
				return state;
			case "unbound": {
				// Its reference's own state says why: not live yet (none) or failed before its first value.
				const error = this.#owner.none();
				return notReady(error) ? NONE_START : { kind: "failed", error, last: undefined };
			}
			case "ended": {
				// Its last state, which never moves (a watch through a re-exposure opens at it); none: its end's error.
				const { kept } = state;
				if (kept?.kind === "value") return kept;
				return { kind: "failed", error: kept?.error ?? state.error, last: undefined };
			}
		}
	}

	/**
	 * A watch subscribed to the bound member itself (as `Source.openWatch` starts one: on a failed member at its last
	 * good value, the failure first).
	 */
	openWatch(context: Context): Watch<JsonValue> {
		this.batch.assertOutside("watch");
		// Followed while the watch is made, until it follows itself: a followed member has a value only then
		// (`openWhenValued` made sure it has one), and a derive behind it stays computed.
		this.follow();
		let watch: Watch<JsonValue>;
		let start: WatchStart;
		try {
			start = this.start();
			if (start.kind === "none") throw this.unreadable();
			// Ended (here or where it forwards to): the end's error, `released` for a release while a watch waited.
			if (start.kind === "failed" && start.last === undefined) throw this.#end ?? start.error;
			const value = start.kind === "value" ? start.value : start.last!;
			watch = new Watch(value, () => this.unsubscribe(watch), this.batch.reportListener);
			this.subscribe(watch);
		} finally {
			this.unfollow();
		}
		if (context.abortSignal !== undefined) watch.observeAbort(context.abortSignal);
		if (start.kind === "failed") watch.fail(keptError(start.error), context);
		return watch;
	}

	/** Whether anything follows it: a watch, a subscriber or a derive (moving or ending it then needs a batch). */
	get inUse(): boolean {
		return this.watched || this.dependents.size > 0;
	}

	/** Whether a watch or a subscriber follows it (through the bound member). */
	get watched(): boolean {
		return (this.#passed?.size ?? 0) > 0;
	}

	/** Feeds `subscriber` the bound member's frames (it subscribes there) and the moves' frames. */
	subscribe(subscriber: Subscriber): void {
		this.#passed ??= new Set();
		if (this.#passed.has(subscriber)) return;
		this.#passed.add(subscriber);
		const state = this.#state;
		if (state.kind === "bound" && state.source instanceof Source) state.source.subscribe(subscriber);
		this.follow();
	}

	/** As `Source.unsubscribe`. */
	unsubscribe(subscriber: Subscriber): void {
		if (this.#passed?.delete(subscriber) !== true) return;
		const state = this.#state;
		if (state.kind === "bound" && state.source instanceof Source) state.source.unsubscribe(subscriber);
		this.unfollow();
	}

	/** The bound member changed: its dependents are marked (its frames reach the subscribers directly). */
	invalidate(): void {
		this.dependents.invalidate();
	}

	/** The bound member's document was retired: its dependents carry the flag on. */
	sourceRetired(visited: Set<Dependent>): void {
		this.dependents.sourceRetired(visited);
	}

	/**
	 * Follows `source`, an instance's member, inside a batch: watches get one frame from the last value (a full one
	 * after a failure); derives downstream are marked and recompute, a failed one included (self-healing).
	 */
	bind(source: DeriveSource): void {
		const state = this.#state;
		if (state.kind === "ended" || (state.kind === "bound" && state.source === source)) return;
		this.#leave();
		if (this.watched) this.#framed = { shown: this.#shown() };
		this.#state = { kind: "bound", source };
		this.#hook(source);
		// Marks the derives downstream: a failed one recomputes too (self-healing).
		this.changed();
	}

	/** Its target loads (a restart, a retry, a new object not live yet): it keeps its last value, and tells nothing. */
	hold(): void {
		const state = this.#state;
		if (state.kind === "held") {
			// Its watches had the failure: the next value stays whole (`told`).
			if (state.failure !== NO_FAILURE) this.#state = { ...state, failure: NO_FAILURE };
			return;
		}
		if (state.kind === "bound") this.#keep(NO_FAILURE);
	}

	/**
	 * Its target failed (`error`: its cause's, a refused version's, a removed type's), inside a batch: it keeps its last
	 * value, its watches and subscribers get one failure call (once per failure) and stay open.
	 */
	fail(error: ChordError, context: Context): void {
		// It keeps an inert copy (nothing of the failed instance's frames or code), and its watches are told it.
		const kept = keptError(error);
		const state = this.#state;
		if (state.kind === "held") {
			if (state.failure !== NO_FAILURE) return;
			this.#state = { kind: "held", value: state.value, failure: kept, told: true };
		} else if (state.kind === "bound") {
			if (!this.#keep(kept)) return;
		} else {
			return;
		}
		this.#call({ kind: "failed", error: kept }, context);
	}

	/**
	 * Its target's live instance lacks the member (not granted), inside a batch: reads throw `error`; watches and
	 * subscribers get one failure call and stay open (a later instance may bring the member back, as `[["r",
	 * value]]`).
	 */
	vanish(error: ChordError, context: Context): void {
		const state = this.#state;
		if (state.kind === "ended") return;
		this.#failWith(error, state.kind === "unbound" ? undefined : this.#lastGood(), context);
	}

	/** Fails with `error`, keeping `last` as its last good value: one failure call, and its dependents marked. */
	#failWith(error: ChordError, last: JsonValue | undefined, context: Context): void {
		this.#leave();
		// It keeps an inert copy, and its watches are told it (a watch's call may wait for a busy listener).
		const kept = keptError(error);
		this.#state = { kind: "failed", error: kept, last };
		this.#call({ kind: "failed", error: kept }, context);
		this.changed();
	}

	/**
	 * Its reference ended, inside a batch: it keeps `kept`, what a read gave when its reference let go (taken before its
	 * target could drop the member it reads: reads return it, none throws `error`), its watches and pass-through
	 * subscribers end `ended`, and derives over it are marked (an admission over it learns of the end so, and fails
	 * closed).
	 */
	end(error: ChordError, kept: Kept | undefined): void {
		this.#leave();
		// Ended first: whatever stops following it now changes nothing (its reference told its object it left).
		this.#state = { kind: "ended", error: keptError(error), kept };
		this.#framed = undefined;
		// A copy: an ending watch unsubscribes itself. Each subscriber dropped is a follow let go of (as
		// `Source.endWatches` does); the leases and derives that follow it let go on their own.
		const passed = this.#passed;
		this.#passed = undefined;
		if (passed !== undefined)
			for (const subscriber of [...passed]) {
				this.unfollow();
				subscriber.end(ENDED);
			}
		this.dependents.invalidate();
	}

	/**
	 * Delivers a move's frame: the diff from the watches' value to the new member's; a failure unless they were told one
	 * already (a first one reaches watches waiting for a first outcome, ERNDL-1242; told one with no last value, a new
	 * member failed with a last value, or an ended one, tells a watch waiting to open to check again, ERNDL-1797); nothing
	 * while the new member has none.
	 */
	deliver(context: Context): void {
		const framed = this.#framed;
		this.#framed = undefined;
		if (framed === undefined) return;
		const start = this.start();
		if (start.kind === "none") return;
		const before = framed.shown;
		if (start.kind === "failed") {
			// Told a failure with nothing to start at, a move to a member failed with a last good value, or onto an ended
			// reference's member (a re-exposure), is what a watch waiting to open checks again (ERNDL-1797); no second
			// failure call.
			if (before === TOLD_NO_LAST) {
				if (start.last !== undefined || this.ended) this.tellRecheck();
			} else if (before !== TOLD) this.#call({ kind: "failed", error: keptError(start.error) }, context);
			return;
		}
		const after = start.value;
		if (after === before) return;
		// After a failure or with no value framed: whole, even when unchanged.
		const ops: readonly Op[] =
			before === TOLD || before === TOLD_NO_LAST || before === NOTHING
				? [["r", after]]
				: diffRevisions(before, after);
		if (ops.length > 0) this.#call({ kind: "value", value: after, ops, retired: false }, context);
	}

	/**
	 * Stops following the bound member and keeps its value (`failure`: the failure it is held with); a member whose value
	 * throws becomes failed, one with none yet (a followed member nothing follows, or one not run yet) keeps nothing.
	 * Whether its watches are still to be told `failure`: not when it keeps no value, nor when they had a failure of
	 * this episode already (a re-exposed reference's member held through its own object's failure).
	 */
	#keep(failure: unknown): boolean {
		const state = this.#state as Extract<SourceState, { readonly kind: "bound" }>;
		const { source } = state;
		const start: WatchStart = this.#asleep ? NOTHING_KEPT : this.#startOf(source);
		// Another reference's member held through its object's failure: its reads give its value (a failed member's
		// throw), while its watches, which are ours too, had that failure (its start).
		const held = start.kind === "failed" && source instanceof ReferenceSource ? source.kept : undefined;
		this.#leave();
		if (held?.kind === "value") {
			this.#state = { kind: "held", value: held.value, failure, told: true };
			return false;
		}
		switch (start.kind) {
			case "value":
				this.#state = { kind: "held", value: start.value, failure, told: failure !== NO_FAILURE };
				return true;
			case "failed":
				this.#state = { kind: "failed", error: keptError(start.error), last: start.last };
				return false;
			case "none":
				this.#state = UNBOUND;
				return false;
		}
	}

	/**
	 * What the member it follows starts at: its value, its failure with its last good value (none while its reference
	 * has not seen the member: `unseen`; seen once, it stays seen), or none.
	 */
	#startOf(source: DeriveSource): WatchStart {
		if (!(source instanceof Source)) return { kind: "value", value: source.value };
		const start = source.start();
		if (start.kind !== "failed" || this.#unseen === undefined) return start;
		if (!this.#unseen()) return { kind: "failed", error: start.error, last: undefined };
		this.#unseen = undefined;
		return start;
	}

	/** A call of its own (a move's frame, a failure) to its watches and subscribers. */
	#call(call: WatchCall<JsonValue>, context: Context): void {
		if (this.#passed !== undefined) for (const subscriber of this.#passed) subscriber.advance(call, context);
	}

	/**
	 * What its watches have before a move: its value; `TOLD` when they had a failure since it (`TOLD_NO_LAST` when no
	 * last good value went with it), `NOTHING` when they had neither (their next value is whole, `[["r", value]]`, even
	 * when unchanged).
	 */
	#shown(): Shown {
		const state = this.#state;
		if (state.kind === "held" && state.told) return TOLD;
		const start = this.start();
		if (start.kind === "value") return start.value;
		if (start.kind === "failed") return start.last === undefined ? TOLD_NO_LAST : TOLD;
		return NOTHING;
	}

	/** Tells its watches and subscribers, which it holds itself, to check it again (`Source.tellRecheck`). */
	protected override tellRecheck(): void {
		if (this.#passed !== undefined) for (const subscriber of this.#passed) subscriber.recheck?.();
	}

	/** Its last good value, which watches opened while it is failed start at; `undefined` when it never had one. */
	#lastGood(): JsonValue | undefined {
		const start = this.start();
		return start.kind === "value" ? start.value : start.kind === "failed" ? start.last : undefined;
	}

	/** Starts reading `source`: its changes mark this source's dependents, its frames reach the subscribers. */
	#hook(source: DeriveSource): void {
		if (!(source instanceof Source)) return;
		source.dependents.add(this);
		if (this.#passed !== undefined) for (const subscriber of this.#passed) source.subscribe(subscriber);
		if (this.followers > 0) source.follow();
	}

	/** Stops following the bound source, when bound: no more marks or frames from it. */
	#leave(): void {
		const state = this.#state;
		if (state.kind !== "bound") return;
		const { source } = state;
		if (!(source instanceof Source)) return;
		source.dependents.delete(this);
		if (this.#passed !== undefined) for (const subscriber of this.#passed) source.unsubscribe(subscriber);
		if (this.followers > 0) source.unfollow();
	}
}

/** A read of a kept state: its value, or its failure thrown. */
export function readKept(kept: Kept): JsonValue {
	if (kept.kind === "failed") throw kept.error;
	return kept.value;
}

/**
 * What a read of `source` (an instance's member, or another reference's) gives now, to keep: its value as it has it (a
 * derive computes only when dirty), the member's own failure, or none (a followed member nothing follows, one not run
 * yet). A reference's source answers as its reads do: its last value while its target is failed or denied.
 */
export function keptOf(source: DeriveSource): Kept | undefined {
	if (source instanceof ReferenceSource) return source.kept;
	if (!(source instanceof Source)) return { kind: "value", value: source.value };
	const start = source.start();
	// A value's start is its source's own state, a `Kept` as it is (no object per member).
	if (start.kind === "value") return start;
	return start.kind === "failed" ? { kind: "failed", error: keptError(start.error) } : undefined;
}
