// Ordered sources (ERNDL-1317, D231, D232): `self.ordered(attach)`, the implementation of an ordered member. Another
// runtime (the things layer's access index) keeps every row of the member in its order and tells changes through a
// synchronous observer, Chord's watch shapes as `self.follow`'s: a value (the whole array) and the ops that made it of
// the one before. The source is attached only while a list reads it (a window is open; ERNDL-1242's rule), so a
// provider computes nothing for nobody; screens of one provider object share one attachment. Each change reaches the
// windows inside the batch that applied it, in its adopt phase, so every list's frame is in that commit; its ops are
// read once here, as splices of the rows before, which each window walks only as far as it reaches. Its one rule is
// decided at its declaration: a plain source's arrays are immutable and the calls made outside a batch are applied
// together on the next microtask; a source over the owner's values (`project`, ERNDL-1381) applies every call at once
// (inside the batch running, or in one of its own), so each call is read against the array and the projections as
// they are at that call, and the owner may splice its array in place.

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

/**
 * An ordered source's values: the whole array, in the member's order (of the rows they are, or project to). Rows of the
 * member without `project`, the owner's values with it.
 */
export type OrderedRowsValue = readonly unknown[];

/** How an ordered source's values become the member's rows (`self.ordered`'s `project`); none: they are its rows. */
export type Projection = (value: unknown) => JsonValue;

/**
 * A change of the owner's values as `self.ordered(attach, { project })`'s observer takes it: splices of the values
 * (`["p", [], at, removed, values]`, top-level, ascending: the cheap path) or the values whole (`["r", values]`);
 * the values are the owner's, never JSON on the wire (each window sends their projections). A value whose row moves is
 * two ascending splices: moving up, in at its new place first, then out behind it (`["p", [], to, 0, [value]]`,
 * `["p", [], from + 1, 1, []]`); moving down, out first, then in. "Out, then in" for a move up is no ascending
 * splices: every window reads the values whole.
 */
export type OrderedValueOp<V> =
	| readonly ["p", readonly [], number, number, readonly V[]]
	| readonly ["r", readonly V[]];

/** One call of an ordered source's observer over the owner's values: its values now and the ops that made them, or a failure. */
export type OrderedValueCall<V> =
	| {
			readonly kind: "value";
			readonly value: readonly V[];
			readonly ops: readonly OrderedValueOp<V>[];
			readonly retired: boolean;
	  }
	| { readonly kind: "failed"; readonly error: unknown };

/** The observer of an ordered source over the owner's values (`self.follow`'s shape, its calls typed by the values). */
export type OrderedValueObserver<V> = {
	/** One change, synchronously: applied at once (in the batch running, else in one of its own). */
	advance(call: OrderedValueCall<V>, context: Context): void;
	/** The followed values ended: `failed` (its runtime failed), or `ended` for good. */
	end(end: WatchEnd): void;
};

/**
 * What `self.ordered(attach, { project })` takes: attaches its observer, resolving with the values and `detach`. Its
 * observer takes calls of its values, `V`, checked: so `V` comes from the attachment's declared type, or, for an
 * attachment written inline, from its return type or `project`'s parameter, one of which it annotates.
 */
export type OrderedValueAttach<V> = (
	observer: OrderedValueObserver<NoInfer<V>>,
	context: Context,
) => Promise<FollowAttachment<readonly V[]> | undefined>;

/**
 * One change of a source's values as its windows take it: at `at` of the values before, `removed` taken out and
 * `inserted` put in. A change's splices are in ascending order and do not overlap.
 */
export type SourceSplice = { readonly at: number; readonly removed: number; readonly inserted: readonly unknown[] };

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

/** Where a window opening on a source starts: its rows, a failure, nothing yet, or nothing ever (its attempt ended). */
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

type Detach = FollowAttachment<unknown[]>["detach"];

/**
 * One attachment, by which its observer's calls are told apart: while it attaches, the last call and the end its
 * runtime made before it resolved (only those count; let go of once the attachment resolved, failed, or was let go of).
 * Its observer and its settlement reach the source only through `source`, set while the source attaches or holds this
 * attachment and cleared when it lets the attachment go: a runtime keeping an old observer, or an attach still pending,
 * holds the token alone, never the source (a source its attempt let go of is collected meanwhile), nor anything of its
 * host: a settlement after that detaches what it brings through the report its settlement was given.
 */
type Pending = {
	last: WatchCall<unknown[]> | undefined;
	end: WatchEnd | undefined;
	source: OrderedSource | undefined;
};

const IDLE: OrderedState = { kind: "idle" };

const NONE_START: OrderedStart = { kind: "none" };

const RETIRED_START: OrderedStart = { kind: "retired" };

/** An ordered member's source: its runtime's rows while a window reads them, each change told to the windows. */
export class OrderedSource {
	/** Type only (`OrderedRows<T>`): its rows. */
	declare readonly "~rows": JsonValue[] | undefined;
	/** How its values become the member's rows (`undefined`: they are its rows); its windows project what they show. */
	readonly project: Projection | undefined;
	readonly #attach: FollowAttach<unknown[]>;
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
	#queued: WatchCall<unknown[]>[] = [];
	/** Whether it tells its windows now, and the last call made meanwhile: applied once it told them (`#tell`). */
	#telling = false;
	#meanwhile: WatchCall<unknown[]> | undefined;
	#scheduled = false;
	/** Whether a check of its windows is queued (a microtask after the last one closed). */
	#checking = false;

	/** `project` given, its values are the owner's (`self.ordered(attach, { project })`): every call applies at once. */
	constructor(attach: FollowAttach<unknown[]>, owner: OrderedOwner, project?: Projection) {
		this.#attach = attach;
		this.#owner = owner;
		this.project = project;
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
		this.#enter({ kind: "detached" });
		this.#queued = [];
		this.#rows = undefined;
		this.#failure = undefined;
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
		if (state.kind === "waiting") clearTimeout(state.timer);
		if (state.kind === "attached" || state.kind === "ended") this.#cleanUp(state.detach);
	}

	/**
	 * Its state becomes `next`: an attachment the state held (attaching or attached) and `next` does not is let go of,
	 * its token cut (its calls and its settlement reach the source no more). Every change of the state goes through it.
	 */
	#enter(next: OrderedState): void {
		const previous = this.#state;
		this.#state = next;
		if (previous.kind !== "attaching" && previous.kind !== "attached") return;
		if ((next.kind === "attaching" || next.kind === "attached") && next.pending === previous.pending) return;
		letGoOf(previous.pending);
	}

	/** It holds nothing: no attachment, no rows, no failure, no backoff. */
	#reset(): void {
		this.#enter(IDLE);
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
		const pending: Pending = { last: undefined, end: undefined, source: this };
		this.#enter({ kind: "attaching", pending });
		queueMicrotask(() => {
			if (!this.#current(pending)) return;
			if (this.#windows.size === 0) {
				this.#reset();
				return;
			}
			this.#owner.metrics.counter("chord.ordered.attaches").add(1, { reason });
			let attaching: Promise<FollowAttachment<unknown[]> | undefined>;
			try {
				attaching = this.#attach(OrderedSource.#observer(pending), this.#owner.context);
			} catch (error) {
				// An attach that throws at its call fails as one that rejects (follow-over's run: one path for both).
				this.#rejected(error);
				return;
			}
			void OrderedSource.#settle(pending, attaching, this.#owner.report);
		});
	}

	/**
	 * Waits for the attachment `pending` stands for, holding the token alone (never the source, which may be let go of
	 * meanwhile), and hands what came to its source; once the source let it go, a late attachment is detached, a throw
	 * of its detach told to `report` (only the settlement holds it, until it settled; the token, which the runtime's
	 * observer keeps, does not).
	 */
	static async #settle(
		pending: Pending,
		attaching: Promise<FollowAttachment<unknown[]> | undefined>,
		report: (error: unknown) => void,
	): Promise<void> {
		let attached: FollowAttachment<unknown[]> | undefined;
		try {
			attached = await attaching;
		} catch (error) {
			const source = pending.source;
			if (source !== undefined) source.#rejected(error);
			return;
		}
		const source = pending.source;
		if (source !== undefined) source.#resolved(pending, attached);
		else if (attached !== undefined) cleanUp(attached.detach, report);
	}

	/** The attachment it attaches rejected (or its attach threw): attached again after the backoff. */
	#rejected(error: unknown): void {
		this.#fail(error);
	}

	/**
	 * The attachment `pending` resolved, while the source attaches it: it is installed (ended by its runtime if it ended
	 * so), its value or its last call's is the rows, whole, and a last call that failed makes it a failed member at once
	 * (its next value heals it: the attachment stays). No attachment (an absent address) and an end `failed` before it
	 * resolved fail the attachment: attached again after the backoff.
	 */
	#resolved(pending: Pending, attached: FollowAttachment<unknown[]> | undefined): void {
		const { last, end } = pending;
		// What came before it is consumed now: the attachment keeps no call of its own beyond this.
		release(pending);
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
		// Ended by its runtime before it resolved, its calls count no more (`ended` holds no token).
		this.#enter(end === undefined ? { kind: "attached", pending, detach } : { kind: "ended", detach });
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
	 * The observer of the attachment `pending`, which its runtime keeps: its closures hold the token alone and reach the
	 * source through it (static: no `this` in their scope), so a runtime keeping an observer of an attachment let go of
	 * keeps no source.
	 */
	static #observer(pending: Pending): FollowObserver<unknown[]> {
		return {
			advance: (call) => {
				const source = pending.source;
				if (source !== undefined) source.#advance(pending, call);
			},
			end: (end) => {
				const source = pending.source;
				if (source !== undefined) source.#end(pending, end);
			},
		};
	}

	/** Whether `pending` is still the attachment it waits for. */
	#current(pending: Pending): boolean {
		const state = this.#state;
		return state.kind === "attaching" && state.pending === pending;
	}

	/**
	 * A call of the runtime: before its attachment resolved, kept as the last one; attached, applied inside a running
	 * batch (after what was queued); outside one, over the owner's values at once in a batch of its own (queued, it
	 * would be read against the array and the projections of a later call: the owner may splice in place, and a mark
	 * may change a projection meanwhile), else queued for one batch on the next microtask. Calls of an attachment let go
	 * of count nothing.
	 */
	#advance(pending: Pending, call: WatchCall<unknown[]>): void {
		if (this.#current(pending)) {
			pending.last = call;
			return;
		}
		const state = this.#state;
		if (state.kind !== "attached" || state.pending !== pending) return;
		const batch = this.#owner.batch;
		if (batch.running) {
			this.#applyQueued();
			this.#apply(call);
			return;
		}
		if (this.project !== undefined) {
			batch.within(() => this.#apply(call), this.#owner.context);
			return;
		}
		this.#queued.push(call);
		this.#schedule();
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
		// Either way its calls count no more: the next state holds no token.
		if (end.kind === "failed") {
			this.#queued = [];
			this.#letGo(state.detach);
			this.#fail(end.error);
			return;
		}
		this.#enter({ kind: "ended", detach: state.detach });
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
	#apply(call: WatchCall<unknown[]>): void {
		if (this.#telling) {
			// Made while its windows are told another (a report's handler repairing the runtime): applied right after.
			this.#meanwhile = call;
			return;
		}
		if (call.kind === "failed") {
			this.#failed(call.error);
			return;
		}
		this.#take(call.value, this.#failure === undefined ? ascendingSplices(call.ops, call.value) : undefined);
	}

	/** Takes `rows` (made of the rows before by `splices`; `undefined`: whole), inside a batch, and tells the windows. */
	#take(rows: OrderedRowsValue, splices: readonly SourceSplice[] | undefined): void {
		this.#rows = rows;
		this.#failure = undefined;
		this.#failing = false;
		this.#delay = undefined;
		this.#tell(() => {
			for (const window of this.#windows) window.sourceChanged(rows, splices);
		});
	}

	/** A failure, inside a batch: the windows are told, the episode reported once; the rows stay as the last ones. */
	#failed(error: unknown): void {
		this.#failure = { error };
		this.#tell(() => {
			if (!this.#failing) {
				this.#failing = true;
				this.#owner.report(handedOut(error));
			}
			for (const window of this.#windows) window.sourceFailed(error);
		});
	}

	/**
	 * Tells its windows (`work`). The calls its runtime makes meanwhile (synchronously: a report's handler repairing it,
	 * a window's list) wait until they were told, then apply right after, in the same turn, as one: the last of them,
	 * its values whole (each window reads them through its end, or its failure), so none is overwritten by the one it
	 * came during. Whole, not one by one: every one of them may have spliced the array in place, so an earlier one's
	 * splices are no longer the array's when it would apply; the last one's values are the array as all of them left it.
	 */
	#tell(work: () => void): void {
		this.#telling = true;
		try {
			work();
		} finally {
			this.#telling = false;
		}
		const last = this.#meanwhile;
		if (last === undefined) return;
		this.#meanwhile = undefined;
		if (last.kind === "failed") this.#failed(last.error);
		else this.#take(last.value, undefined);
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
		this.#enter({ kind: "waiting", timer });
		this.#owner.batch.within(() => this.#failed(error), this.#owner.context);
	}

	/** Detaches an attachment let go of on the next microtask, outside any batch (its runtime may call Chord). */
	#letGo(detach: Detach): void {
		queueMicrotask(() => this.#cleanUp(detach));
	}

	/** Detaches its runtime; a detach that throws is reported (`follow_failed`). */
	#cleanUp(detach: Detach): void {
		cleanUp(detach, this.#owner.report);
	}
}

/** Detaches a runtime; a detach that throws is reported (`follow_failed`). */
function cleanUp(detach: Detach, report: (error: unknown) => void): void {
	try {
		detach();
	} catch (error) {
		report(handedOut(error));
	}
}

/** Lets go of the calls an attachment made before it resolved; the token stays, fencing its later calls. */
function release(pending: Pending): void {
	pending.last = undefined;
	pending.end = undefined;
}

/** The source lets the attachment `pending` go: its calls and its settlement reach the source no more. */
function letGoOf(pending: Pending): void {
	release(pending);
	pending.source = undefined;
}

/**
 * A change's ops read once for every window (D232 2): as splices of the rows before when they are all top-level splices
 * in ascending order (each at or after the rows the one before put in), else `undefined` (the windows take the rows
 * whole). Splices that touch (one starts where the one before stopped in the rows before) are one: their rows put in
 * stand together in the new rows, `rows`, and are taken from there as one slice when more than one op brought them,
 * once the whole change read as splices (an op's own array otherwise, no copy); a splice that takes out and puts in
 * nothing is dropped. So two splices a window sees have an unchanged row between them, and a run of single-row ops
 * costs a window one splice. One pass over the ops, whatever the number of windows. Exported for the tests of the
 * source and the window, which tell a stub's changes as the source reads them.
 */
export function ascendingSplices(ops: readonly Op[], rows: OrderedRowsValue): readonly SourceSplice[] | undefined {
	const splices: Splice[] = [];
	// The splices whose rows several ops brought, sliced from the new rows once the whole change read as splices (a
	// change that falls back to whole rows copies nothing).
	const slices: { readonly splice: Splice; readonly start: number; readonly end: number }[] = [];
	// Where an op is in the rows before: the earlier splices' rows put in and taken out shift it.
	let shift = 0;
	let next = 0;
	// The splice being read, until one that does not touch it: where its rows put in start in the new rows, how many,
	// the last op's array of them, and how many ops brought them (one: that array is all of them).
	let run: { at: number; removed: number; start: number; count: number; inserted: readonly unknown[] } | undefined;
	let bringing = 0;
	const close = (): void => {
		if (run === undefined) return;
		// Several ops' rows: `inserted` stands for them until the slice below replaces it.
		const splice: Splice = { at: run.at, removed: run.removed, inserted: run.inserted };
		splices.push(splice);
		if (bringing > 1) slices.push({ splice, start: run.start, end: run.start + run.count });
	};
	for (const op of ops) {
		if (op[0] !== "p" || op[1].length !== 0) return undefined;
		const [, , now, removed, inserted] = op;
		const at = now - shift;
		if (at < next) return undefined;
		next = at + removed;
		shift += inserted.length - removed;
		if (removed === 0 && inserted.length === 0) continue;
		if (run !== undefined && run.at + run.removed === at) {
			run.removed += removed;
			run.count += inserted.length;
			if (inserted.length > 0) {
				bringing++;
				run.inserted = inserted;
			}
			continue;
		}
		close();
		run = { at, removed, start: now, count: inserted.length, inserted };
		bringing = inserted.length > 0 ? 1 : 0;
	}
	close();
	for (const { splice, start, end } of slices) splice.inserted = rows.slice(start, end);
	return splices;
}

/** A splice as `ascendingSplices` builds it: its rows put in set once the change read as splices. */
type Splice = { readonly at: number; readonly removed: number; inserted: readonly unknown[] };
