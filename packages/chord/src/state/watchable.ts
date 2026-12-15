// Chord's JSON watchables: sources (documents and derives, with their watches and dependent derives) and constants.

import { awaitWithContext, type Context } from "../context/index.ts";
import { ChordError } from "../data/index.ts";
import type { Op } from "../delta/index.ts";
import type { JsonValue } from "../json.ts";
import { Watch, type Watchable, type WatchCall, type WatchEnd } from "../watch.ts";
import type { Batch } from "./batch.ts";
import { Dependents } from "./dependents.ts";

/**
 * A synchronous subscriber of a source (a hold over a link, a reference's member): fed the source's call inside the batch
 * that made it, before the batch ends, so everything one commit changed can leave in one message. The watch's own sink
 * shape (`Watch.advance`, `Watch.end`).
 */
export interface Subscriber {
	/**
	 * The source's call of this batch, in its batch's `context`: a value (the ops from the previous one, and whether its
	 * document was retired in it, or for a derive one of its sources' documents), or a failure it may recover from; the
	 * next value after a failure is `[["r", value]]`.
	 */
	advance(call: WatchCall<JsonValue>, context: Context): void;
	/** The source ended for good with `end`; nothing follows, and the subscriber is dropped. */
	end(end: WatchEnd): void;
	/**
	 * The source ended for good after its last call (a followed runtime ended): a subscriber delivering later (a watch)
	 * ends `ended` once it delivered what it was given, others end now.
	 */
	endAfterDelivery(): void;
	/**
	 * Check the source again, though this batch gave no call (ERNDL-1797): its subscribers were told a failure with no
	 * last good value, and in this batch it gained one (a value and a failure in one batch, a derive read mid-batch, a
	 * reference's move to a member failed after a value) or, for a reference's member, its move made it ended. No
	 * second failure call is sent; only a subscriber waiting to open a watch (`openWhenValued`) takes it.
	 */
	recheck?(): void;
}

/**
 * What a new watch of a source starts at (design §11): its value, or, while it is failed, the failure and its last good
 * value (`undefined` when it never had one: a watch cannot start then, there is nothing to start at), or none (ERNDL-1242:
 * no value because nothing follows it, or it has not run yet).
 */
export type WatchStart =
	| { readonly kind: "value"; readonly value: JsonValue }
	| { readonly kind: "failed"; readonly error: unknown; readonly last: JsonValue | undefined }
	| { readonly kind: "none" };

/**
 * No value to start at (a `WatchStart`), shared: nothing is built to say so; the `not_ready` a read throws is built
 * only where it is thrown (`Source.unreadable`).
 */
export const NONE_START: WatchStart = { kind: "none" };

/**
 * An error Chord keeps past the call that raised it or hands to apps (a failure call, a report, a failed state), its
 * stack made text first, and its causes' (`cause`, an `AggregateError`'s `errors`): until then V8 keeps each frame's
 * function and receiver, which would keep the code and the host behind the throw (a retired plugin generation, the
 * facets of a host's load) alive for as long as the error is kept.
 */
export function handedOut<E>(error: E): E {
	if (!(error instanceof Error)) return error;
	void error.stack;
	const causes = causesOf(error);
	// A chain may loop: each error is made text once.
	if (causes.length > 0) formatCauses(causes, new Set([error]));
	return error;
}

/** Makes the stacks of `causes` text, and their causes', each error once (`seen`). */
function formatCauses(causes: readonly unknown[], seen: Set<Error>): void {
	for (const each of causes) {
		if (!(each instanceof Error) || seen.has(each)) continue;
		seen.add(each);
		void each.stack;
		formatCauses(causesOf(each), seen);
	}
}

/** No causes: the shared empty list. */
const NO_CAUSES: readonly unknown[] = [];

/** What an error was caused by: its `cause` and an `AggregateError`'s `errors` (most errors have none: no list made). */
function causesOf(error: Error): readonly unknown[] {
	const errors: readonly unknown[] = error instanceof AggregateError ? error.errors : NO_CAUSES;
	return error.cause === undefined ? errors : [error.cause, ...errors];
}

/**
 * What reads a source and is marked by its changes: a derive, or a reference's member forwarding to derives (`Source.
 * dependents`).
 */
export interface Dependent {
	/** The source changed in the current batch: flags only, no compute. */
	invalidate(): void;
	/** A source's document was retired in the current batch (rule 21); `visited` keeps a diamond walked once. */
	sourceRetired(visited: Set<Dependent>): void;
}

const ENDED: WatchEnd = { kind: "ended" };

/**
 * A changing value on a host (a singleton document, a derive, a replica): its watches and subscribers get one frame
 * per batch that changed it, and the derives reading it are marked dirty when it changes.
 */
export abstract class Source implements Watchable<JsonValue> {
	/** Derives reading this source (and references' members forwarding to some); each removes itself when it stops. */
	readonly dependents = new Dependents();
	protected readonly batch: Batch;
	/** Its watches and subscribers, each made by its first: most sources (a reference's members) never have one. */
	#watches: Set<Watch<JsonValue>> | undefined;
	#subscribers: Set<Subscriber> | undefined;
	/**
	 * How many follow it (ERNDL-1242): its watches, its subscribers and whatever follows it on their behalf (a derive or a
	 * reference's member that is followed, an object for its plain members, a reader for its arguments).
	 */
	#followers = 0;

	constructor(batch: Batch) {
		this.batch = batch;
	}

	abstract get value(): JsonValue;

	/** How many follow it: a source nobody follows may let go of its value (a paused reader, design §11). */
	get followers(): number {
		return this.#followers;
	}

	/** One more follows it; the first makes it `followed()`. */
	follow(): void {
		if (this.#followers++ === 0) this.followed();
	}

	/** One fewer follows it (one that followed it); the last makes it `unfollowed()`. */
	unfollow(): void {
		if (--this.#followers === 0) this.unfollowed();
	}

	/** Something follows it now and nothing did: a derive follows its sources, a paused reader reads again. */
	protected followed(): void {}

	/** Nothing follows it any more: a derive lets go of its sources, a reader pauses a microtask later. */
	protected unfollowed(): void {}

	/** Whether a watch or a subscriber follows this source. */
	get watched(): boolean {
		return (this.#watches?.size ?? 0) > 0 || (this.#subscribers?.size ?? 0) > 0;
	}

	/**
	 * Whether it ended for good (its owner or its reference ended): nothing reaches a watch or a subscriber of it any more,
	 * so a watch waiting for its first value rejects (`openWhenValued`). A source that can end says so from its own state.
	 */
	get ended(): boolean {
		return false;
	}

	/**
	 * A watch of it; a source with nothing to start a watch at (no value yet, or failed before its first value) is
	 * followed until it has (`openWhenValued`), then watched; rejects only when it ends or `context` aborts first.
	 */
	async watch(context: Context): Promise<Watch<JsonValue>> {
		// Checked before the wait too: a reentrant watch never subscribes (`openWatch` checks for its direct callers).
		this.batch.assertOutside("watch");
		if (!startable(this)) return openWhenValued(this, () => this.openWatch(context), context);
		return this.openWatch(context);
	}

	/**
	 * `watch` without the Promise, for references, which must register the watch before anything else runs. On a failed
	 * source it opens at the last good value and its first call is the failure; with no value to start at it throws the
	 * failure (or the `not_ready` of a source with none).
	 */
	openWatch(context: Context): Watch<JsonValue> {
		this.batch.assertOutside("watch");
		const start = this.start();
		if (start.kind === "none") throw this.unreadable();
		if (start.kind === "failed" && start.last === undefined) throw start.error;
		const value = start.kind === "value" ? start.value : start.last!;
		this.#watches ??= new Set();
		const watches = this.#watches;
		const watch: Watch<JsonValue> = new Watch(
			value,
			() => {
				watches.delete(watch);
				this.unfollow();
			},
			this.batch.reportListener,
		);
		watches.add(watch);
		this.follow();
		if (context.abortSignal !== undefined) watch.observeAbort(context.abortSignal);
		if (start.kind === "failed") watch.fail(start.error, context);
		return watch;
	}

	/**
	 * What a read of it throws while its start is `none` (the `not_ready` that says why), built only when asked: a
	 * watch that cannot start throws it.
	 */
	unreadable(): unknown {
		try {
			void this.value;
		} catch (error) {
			return error;
		}
		// A source whose start is none has no value to read: never reached.
		return undefined;
	}

	/**
	 * What a new watch starts at; a source that can fail and recover tells its failure (`WatchStart`). Total: a value that
	 * throws is a failure with nothing to start at (a followed source read before it attached), so a derive or a reader
	 * asking whether a source has a value gets an answer.
	 */
	start(): WatchStart {
		try {
			return { kind: "value", value: this.value };
		} catch (error) {
			return { kind: "failed", error, last: undefined };
		}
	}

	/** Feeds `subscriber` every frame from now on, inside each batch; the caller took the current value first. */
	subscribe(subscriber: Subscriber): void {
		this.#subscribers ??= new Set();
		if (this.#subscribers.has(subscriber)) return;
		this.#subscribers.add(subscriber);
		this.follow();
	}

	unsubscribe(subscriber: Subscriber): void {
		if (this.#subscribers?.delete(subscriber) === true) this.unfollow();
	}

	/** Delivers this batch's frame to its watches; called once per batch that listed it with `changed`. */
	abstract deliver(context: Context): void;

	/** Records a change in the current batch: listed for a frame when watched, and every dependent marked dirty. */
	protected changed(): void {
		if (this.watched) this.batch.changed(this);
		this.dependents.invalidate();
	}

	/**
	 * Records a retirement of this source's document in the current batch: every derive reading it, directly or
	 * through other derives, carries the flag on in its frame (rule 21). Called after `changed`.
	 */
	protected retiredInBatch(): void {
		// Allocated only for a retirement, which is rare.
		const visited = new Set<Dependent>();
		this.dependents.sourceRetired(visited);
	}

	/**
	 * Tells its subscribers to check it again though this batch gives them no call (`Subscriber.recheck`): called only
	 * when a failure they were told with no last good value gained one, so a repeated failure walks no subscriber.
	 */
	protected tellRecheck(): void {
		if (this.#subscribers !== undefined) for (const subscriber of this.#subscribers) subscriber.recheck?.();
	}

	/** Queues one frame on every watch and feeds it to every subscriber. */
	protected publish(value: JsonValue, ops: readonly Op[], retired: boolean, context: Context): void {
		this.forward({ kind: "value", value, ops, retired }, context);
	}

	/** Queues `call` on every watch and feeds it to every subscriber, as it is (a reference's member passes one on). */
	protected forward(call: WatchCall<JsonValue>, context: Context): void {
		if (this.#watches !== undefined) for (const watch of this.#watches) watch.advance(call, context);
		if (this.#subscribers !== undefined)
			for (const subscriber of this.#subscribers) subscriber.advance(call, context);
	}

	/**
	 * Gives every watch and subscriber one failure call (design §11): the source cannot compute its value now and may
	 * recover; they stay open, and its next value is `[["r", value]]`.
	 */
	protected failWatches(error: unknown, context: Context): void {
		this.forward({ kind: "failed", error: handedOut(error) }, context);
	}

	/**
	 * Ends every watch and subscriber for good once what they were given is delivered (a followed runtime ended after a
	 * last call, Durable's `endAfterDelivery`): `ended`; nothing follows.
	 */
	protected endWatchesAfterDelivery(): void {
		if (this.#watches !== undefined) for (const watch of [...this.#watches]) watch.endAfterDelivery();
		if (this.#subscribers === undefined || this.#subscribers.size === 0) return;
		const subscribers = [...this.#subscribers];
		this.#subscribers.clear();
		for (const subscriber of subscribers) {
			this.unfollow();
			subscriber.endAfterDelivery();
		}
	}

	/** Ends every watch and subscriber for good (its owner ended): `ended`; nothing follows. */
	protected endWatches(): void {
		// Ending detaches, which deletes the current entry (safe while iterating) and runs no listener.
		if (this.#watches !== undefined) for (const watch of this.#watches) watch.end(ENDED);
		if (this.#subscribers === undefined || this.#subscribers.size === 0) return;
		// A copy: a subscriber may unsubscribe as it ends.
		const subscribers = [...this.#subscribers];
		this.#subscribers.clear();
		for (const subscriber of subscribers) {
			this.unfollow();
			subscriber.end(ENDED);
		}
	}
}

/** A watchable that never changes (start data, §18); usable as a state member and as a derive source. */
export function constant<const T extends JsonValue>(value: T): Watchable<T> {
	// The constant holds `value` as it was given.
	return new Constant(value) as unknown as Watchable<T>;
}

/** The watchable behind `constant(value)`: its watches never get a frame and end only by stop or cancellation. */
export class Constant implements Watchable<JsonValue> {
	readonly value: JsonValue;

	constructor(value: JsonValue) {
		this.value = value;
	}

	async watch(context: Context): Promise<Watch<JsonValue>> {
		return this.openWatch(context);
	}

	/** As `Source.openWatch`; nothing is delivered, so nothing is reported. */
	openWatch(context: Context): Watch<JsonValue> {
		const watch = new Watch<JsonValue>(
			this.value,
			() => {},
			() => {},
		);
		if (context.abortSignal !== undefined) watch.observeAbort(context.abortSignal);
		return watch;
	}
}

/** Whether `source` has no value yet because nothing followed it, or it has not run yet (its start is `none`). */
export function valueless(source: Source): boolean {
	return source.start().kind === "none";
}

/** Whether a watch can open at `source` now: it has a value, or a failure with a last good value to open at. */
export function startable(source: Source): boolean {
	const start = source.start();
	return start.kind === "value" || (start.kind === "failed" && start.last !== undefined);
}

/** Whether `error` is `not_ready`: a value read before it exists. */
export function notReady(error: unknown): boolean {
	return error instanceof ChordError && error.code === "not_ready";
}

/**
 * `open()` once `source`, not `startable` now, has something to start a watch at (ERNDL-1797: a value, or a failure
 * after one), following it meanwhile (ERNDL-1242: a paused reader runs, a replica's member is asked of its provider, a
 * failed list retries) until `open` made what follows it from then on (a watch): its follow is never let go in between,
 * so nothing pauses it. A failure before the first value is waited through: the source recovers by itself (a derive
 * recomputes, a list retries, a later binding brings a member back). Rejects only when the source ends (`open` throws
 * the end's error) or `context` aborts.
 */
export async function openWhenValued<W>(source: Source, open: () => W, context: Context): Promise<W> {
	// An ended source tells a new subscriber nothing: it opens (throwing the end's error) with no waiter registered.
	if (source.ended) return open();
	let frame = Promise.withResolvers<void>();
	let ended = false;
	const end = () => {
		ended = true;
		frame.resolve();
	};
	// Woken by every frame, a failure too, and by a recheck with no call (`Subscriber.recheck`).
	const wake = () => frame.resolve();
	const waiting: Subscriber = { advance: wake, end, endAfterDelivery: end, recheck: wake };
	source.subscribe(waiting);
	try {
		// Followed now, it may have one at once (a followed member over a document of this host). Each pass waits for the
		// source's next frame, recheck or end: nothing polls.
		while (!ended && !source.ended && !startable(source)) {
			await awaitWithContext(frame.promise, context);
			frame = Promise.withResolvers<void>();
		}
		return open();
	} finally {
		source.unsubscribe(waiting);
	}
}
