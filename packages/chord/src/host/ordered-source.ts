// Ordered sources (ERNDL-1317, D231, D232): `self.ordered(attach)`, the implementation of an ordered member. Another
// runtime (the things layer's access index) keeps every row of the member in its order and tells changes through a
// synchronous observer, Chord's watch shapes as `self.follow`'s: a value (the whole array, immutable by convention)
// and the ops that made it of the one before. The source is attached only while a list reads it (a window is open;
// ERNDL-1242's rule), so a provider computes nothing for nobody; screens of one provider object share one attachment.
// Each change reaches the windows inside the batch that applied it, in its adopt phase, so every list's frame is in
// that commit; its ops are read once here, as splices of the rows before, which each window walks only as far as it
// reaches.

import type { Context } from "../context/index.ts";
import { ChordError } from "../data/index.ts";
import type { Op } from "../delta/index.ts";
import type { JsonValue } from "../json.ts";
import { type Batch, handedOut } from "../state/internal.ts";
import type { ChordMetrics } from "../telemetry.ts";
import type { WatchCall, WatchEnd } from "../watch.ts";
import { nextDelay } from "./backoff.ts";
import type { FollowAttach, FollowAttachment, FollowObserver } from "./follow.ts";

/** Who an ordered source belongs to: its attempt. */
export type OrderedOwner = {
	readonly label: string;
	/** What its attachments run under: the object's context under its attempt's signal. */
	readonly context: Context;
	/** Its host's instruments: its attachments are counted there (`chord.ordered.attaches`). */
	readonly metrics: ChordMetrics;
	readonly batch: Batch;
	/** A failure (`follow_failed`), once per failure episode, or a runtime's detach that threw. */
	report(error: unknown): void;
};

/** An ordered source's rows: the whole array, in the member's order. */
export type OrderedRowsValue = readonly JsonValue[];

/**
 * One change of a source's rows as its windows take it: at `at` of the rows before, `removed` rows taken out and
 * `inserted` put in. A change's splices are in ascending order and do not overlap.
 */
export type SourceSplice = { readonly at: number; readonly removed: number; readonly inserted: readonly JsonValue[] };

/** A window over an ordered source (`ordered-window.ts`): told of its changes, each inside the batch that made it. */
export interface RowsListener {
	/**
	 * The rows now, and the splices of the rows it was told last that made them; `undefined`: take them whole (a first
	 * value, a value after a failure, a new attachment, ops that are no ascending top-level splices).
	 */
	sourceChanged(rows: OrderedRowsValue, splices: readonly SourceSplice[] | undefined): void;
	/** The source failed (its runtime, its attachment): the rows it was told last are no longer current. */
	sourceFailed(error: unknown): void;
	/** Its attempt ended: the source tells nothing more. */
	sourceRetired(): void;
}

/** What a window opening on a source starts at: its rows, a failure, nothing yet, or nothing ever (its attempt ended). */
export type OrderedStart =
	| { readonly kind: "rows"; readonly rows: OrderedRowsValue }
	| { readonly kind: "failed"; readonly error: unknown }
	| { readonly kind: "none" }
	| { readonly kind: "retired" };

/**
 * Where a source stands: no attachment (nothing reads it), attaching (the attachment `pending` stands for), attached,
 * ended by its runtime for good (its rows stay while windows read them), waiting to attach again after a failure, or
 * detached (its attempt ended).
 */
type OrderedState =
	| { readonly kind: "idle" }
	| { readonly kind: "attaching"; readonly pending: Pending }
	| { readonly kind: "attached"; readonly pending: Pending; readonly detach: Detach }
	| { readonly kind: "ended"; readonly detach: Detach }
	| { readonly kind: "waiting"; readonly timer: ReturnType<typeof setTimeout> }
	| { readonly kind: "detached" };

type Detach = FollowAttachment<JsonValue[]>["detach"];

/**
 * One attachment, by which its observer's calls are told apart: while it attaches, the last call and the end its runtime
 * made before it resolved (only those count; let go of once the attachment resolved, failed, or was let go of).
 */
type Pending = { last: WatchCall<JsonValue[]> | undefined; end: WatchEnd | undefined };

const IDLE: OrderedState = { kind: "idle" };

const NONE_START: OrderedStart = { kind: "none" };

const RETIRED_START: OrderedStart = { kind: "retired" };

/** An ordered member's source: its runtime's rows while a window reads them, each change told to the windows. */
export class OrderedSource {
	/** Type only (`OrderedRows<T>`): its rows. */
	declare readonly "~rows": JsonValue[] | undefined;
	readonly #attach: FollowAttach<JsonValue[]>;
	readonly #owner: OrderedOwner;
	readonly #windows = new Set<RowsListener>();
	#state: OrderedState = IDLE;
	/** Its rows while it has them; kept through a failure (a failed source's last rows), dropped when idle. */
	#rows: OrderedRowsValue | undefined;
	/** Its failure, until its next value. */
	#failure: { readonly error: unknown } | undefined;
	/** From a failure to the next value: the episode is reported once. */
	#failing = false;
	/** The backoff of the attachment after a failure; reset by a value. */
	#delay: number | undefined;
	/** Calls not applied yet: made outside a batch, applied in one on the next microtask. */
	#queued: WatchCall<JsonValue[]>[] = [];
	#scheduled = false;
	/** Whether a check of its windows is queued (a microtask after the last one closed). */
	#checking = false;

	constructor(attach: FollowAttach<JsonValue[]>, owner: OrderedOwner) {
		this.#attach = attach;
		this.#owner = owner;
	}

	/** Its object in errors. */
	get label(): string {
		return this.#owner.label;
	}

	/** Its rows now, as a `more` reads them; `undefined` while it has none or is failed. */
	get rows(): OrderedRowsValue | undefined {
		return this.#failure === undefined ? this.#rows : undefined;
	}

	/**
	 * `window` reads it from now on, starting at what this returns; the first window attaches it (unless its attempt
	 * ended, or it waits to attach again).
	 */
	open(window: RowsListener): OrderedStart {
		const state = this.#state;
		if (state.kind === "detached") return RETIRED_START;
		this.#windows.add(window);
		if (state.kind === "idle") this.#start("demand");
		const failure = this.#failure;
		if (failure !== undefined) return { kind: "failed", error: failure.error };
		const rows = this.#rows;
		return rows === undefined ? NONE_START : { kind: "rows", rows };
	}

	/** `window` reads it no more; a microtask after the last one went (none came back), it lets go of its runtime. */
	close(window: RowsListener): void {
		if (!this.#windows.delete(window) || this.#windows.size > 0 || this.#checking) return;
		this.#checking = true;
		queueMicrotask(() => {
			this.#checking = false;
			if (this.#windows.size === 0) this.#idle();
		});
	}

	/** Its attempt ended: its runtime is detached, its windows retire, it tells nothing more. */
	detach(): void {
		const state = this.#state;
		this.#state = { kind: "detached" };
		this.#queued = [];
		this.#rows = undefined;
		this.#failure = undefined;
		if (state.kind === "attaching") release(state.pending);
		if (state.kind === "waiting") clearTimeout(state.timer);
		if (state.kind === "attached" || state.kind === "ended") this.#cleanUp(state.detach);
		const windows = [...this.#windows];
		this.#windows.clear();
		for (const window of windows) window.sourceRetired();
	}

	/**
	 * Nothing reads it: its runtime is let go of (an attachment still pending is dropped when it resolves, and the calls
	 * it made meanwhile at once), its rows too.
	 */
	#idle(): void {
		const state = this.#state;
		if (state.kind === "detached" || state.kind === "idle") return;
		this.#reset();
		if (state.kind === "attaching") release(state.pending);
		if (state.kind === "waiting") clearTimeout(state.timer);
		if (state.kind === "attached" || state.kind === "ended") this.#cleanUp(state.detach);
	}

	/** It holds nothing: no attachment, no rows, no failure, no backoff. */
	#reset(): void {
		this.#state = IDLE;
		this.#queued = [];
		this.#rows = undefined;
		this.#failure = undefined;
		this.#failing = false;
		this.#delay = undefined;
	}

	/**
	 * Attaches its runtime (`reason` counted) on the next microtask, outside the batch a window opened in (the runtime
	 * may call Chord, which a batch refuses), when a window still reads it then: a window opened and closed in one turn
	 * attaches nothing: it is idle again at once, so a window opening later starts an attachment of its own. Its calls
	 * count from then on, only the last one before it resolved.
	 */
	#start(reason: "demand" | "retry"): void {
		const pending: Pending = { last: undefined, end: undefined };
		this.#state = { kind: "attaching", pending };
		queueMicrotask(() => {
			if (!this.#current(pending)) return;
			if (this.#windows.size === 0) {
				this.#reset();
				return;
			}
			this.#owner.metrics.counter("chord.ordered.attaches").add(1, { reason });
			void this.#attached(pending);
		});
	}

	/**
	 * The attachment `pending` resolved. Current: it is installed (ended by its runtime if it ended so), its value or its
	 * last call's is the rows, whole, and a last call that failed makes it a failed member at once (its next value heals
	 * it: the attachment stays). A rejection, no attachment (an absent address) and an end `failed` before it resolved
	 * fail the attachment: attached again after the backoff; an attach that throws at its call fails it the same way.
	 * Not current (let go of meanwhile): detached.
	 */
	async #attached(pending: Pending): Promise<void> {
		let attached: FollowAttachment<JsonValue[]> | undefined;
		try {
			// Called inside the try (as follow-over's run): a runtime's attach may throw before it returns a promise.
			attached = await this.#attach(this.#observer(pending), this.#owner.context);
		} catch (error) {
			release(pending);
			if (this.#current(pending)) this.#fail(error);
			return;
		}
		const { last, end } = pending;
		// What came before it is consumed now: the attachment keeps no call of its own beyond this.
		release(pending);
		if (!this.#current(pending)) {
			if (attached !== undefined) this.#cleanUp(attached.detach);
			return;
		}
		if (attached === undefined) {
			this.#fail(
				new ChordError({ code: "unavailable", message: `${this.#owner.label}: the ordered source is absent` }),
			);
			return;
		}
		// Taken apart: the state keeps `detach` alone, never the attachment and its first value.
		const { value, detach } = attached;
		if (end?.kind === "failed") {
			this.#cleanUp(detach);
			this.#fail(end.error);
			return;
		}
		this.#state = end === undefined ? { kind: "attached", pending, detach } : { kind: "ended", detach };
		this.#owner.batch.within(() => {
			if (last?.kind !== "failed") {
				this.#take(last === undefined ? value : last.value, undefined);
				return;
			}
			this.#rows = value;
			this.#failed(last.error);
		}, this.#owner.context);
	}

	/**
	 * The observer of the attachment `pending`, which its runtime keeps: made here, so that its closures hold the token
	 * alone (closures made in `#attached` would share its scope, and so its first value and calls, for the
	 * attachment's life).
	 */
	#observer(pending: Pending): FollowObserver<JsonValue[]> {
		return { advance: (call) => this.#advance(pending, call), end: (end) => this.#end(pending, end) };
	}

	/** Whether `pending` is still the attachment it waits for. */
	#current(pending: Pending): boolean {
		const state = this.#state;
		return state.kind === "attaching" && state.pending === pending;
	}

	/**
	 * A call of the runtime: before its attachment resolved, kept as the last one; attached, applied inside a running
	 * batch (after what was queued), else queued for one batch on the next microtask. Calls of an attachment let go of
	 * count nothing.
	 */
	#advance(pending: Pending, call: WatchCall<JsonValue[]>): void {
		if (this.#current(pending)) {
			pending.last = call;
			return;
		}
		const state = this.#state;
		if (state.kind !== "attached" || state.pending !== pending) return;
		if (!this.#owner.batch.running) {
			this.#queued.push(call);
			this.#schedule();
			return;
		}
		this.#applyQueued();
		this.#apply(call);
	}

	/**
	 * The runtime ended its observer: `failed` is a failure (attached again after the backoff), `ended` is final for
	 * this attachment (its rows stay while windows read them, what was queued applies first).
	 */
	#end(pending: Pending, end: WatchEnd): void {
		if (this.#current(pending)) {
			pending.end ??= end;
			return;
		}
		const state = this.#state;
		if (state.kind !== "attached" || state.pending !== pending) return;
		if (end.kind === "failed") {
			this.#queued = [];
			this.#letGo(state.detach);
			this.#fail(end.error);
			return;
		}
		this.#state = { kind: "ended", detach: state.detach };
	}

	#schedule(): void {
		if (this.#scheduled) return;
		this.#scheduled = true;
		this.#owner.batch.soon(() => {
			this.#scheduled = false;
			this.#applyQueued();
		}, this.#owner.context);
	}

	#applyQueued(): void {
		const queued = this.#queued;
		if (queued.length === 0) return;
		this.#queued = [];
		for (const call of queued) this.#apply(call);
	}

	/**
	 * Applies one call inside the running batch: its rows and their splices (whole after a failure), or its failure, told
	 * to the windows.
	 */
	#apply(call: WatchCall<JsonValue[]>): void {
		if (call.kind === "failed") {
			this.#failed(call.error);
			return;
		}
		this.#take(call.value, this.#failure === undefined ? ascendingSplices(call.ops) : undefined);
	}

	/** Takes `rows` (made of the rows before by `splices`; `undefined`: whole), inside a batch, and tells the windows. */
	#take(rows: OrderedRowsValue, splices: readonly SourceSplice[] | undefined): void {
		this.#rows = rows;
		this.#failure = undefined;
		this.#failing = false;
		this.#delay = undefined;
		for (const window of this.#windows) window.sourceChanged(rows, splices);
	}

	/** A failure, inside a batch: the windows are told, the episode reported once; the rows stay as the last ones. */
	#failed(error: unknown): void {
		this.#failure = { error };
		if (!this.#failing) {
			this.#failing = true;
			this.#owner.report(handedOut(error));
		}
		for (const window of this.#windows) window.sourceFailed(error);
	}

	/**
	 * The attachment failed (it rejected, answered `undefined`, or its runtime ended it `failed`): with windows open, a
	 * failure the windows are told, and an attachment again after the backoff (follow-over's: 1 s doubling to 60 s);
	 * without, nothing reads it (idle).
	 */
	#fail(error: unknown): void {
		if (this.#windows.size === 0) {
			this.#reset();
			return;
		}
		this.#delay = nextDelay(this.#delay);
		const timer = setTimeout(() => {
			if (this.#state.kind === "waiting") this.#start("retry");
		}, this.#delay);
		this.#state = { kind: "waiting", timer };
		this.#owner.batch.within(() => this.#failed(error), this.#owner.context);
	}

	/** Detaches an attachment let go of on the next microtask, outside any batch (its runtime may call Chord). */
	#letGo(detach: Detach): void {
		queueMicrotask(() => this.#cleanUp(detach));
	}

	/** Detaches its runtime; a detach that throws is reported (`follow_failed`). */
	#cleanUp(detach: Detach): void {
		try {
			detach();
		} catch (error) {
			this.#owner.report(handedOut(error));
		}
	}
}

/** Lets go of the calls an attachment made before it resolved; the token stays, fencing its later calls. */
function release(pending: Pending): void {
	pending.last = undefined;
	pending.end = undefined;
}

/**
 * A change's ops read once for every window (D232 2): as splices of the rows before when they are all top-level
 * splices in ascending order (each at or after the rows the one before put in), else `undefined` (the windows take the
 * rows whole). One pass over the ops, whatever the number of windows. Exported for the tests of the source and the
 * window, which tell a stub's changes as the source reads them.
 */
export function ascendingSplices(ops: readonly Op[]): readonly SourceSplice[] | undefined {
	const splices: SourceSplice[] = [];
	// Where an op is in the rows before: the earlier splices' rows put in and taken out shift it.
	let shift = 0;
	let next = 0;
	for (const op of ops) {
		if (op[0] !== "p" || op[1].length !== 0) return undefined;
		const [, , atNow, removed, inserted] = op;
		const at = atNow - shift;
		if (at < next) return undefined;
		next = at + removed;
		shift += inserted.length - removed;
		splices.push({ at, removed, inserted });
	}
	return splices;
}
