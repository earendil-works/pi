// Lists over an ordered source (ERNDL-1317, D231, D232; design §11 "Lists over an ordered source"):
// `self.list(name, ref.rows, { first })`, a reference's ordered member a screen loads more of. Its value is
// `{ rows, moreAfter }`: the source's rows from the start of its order through the list's end, or all of them while it
// has none (`ordered-window.ts`); `moreAfter` is exact. A loaded row leaves only when it left the source or moved behind
// the end; `more` reads the source's current rows at its call. The object keeps the end across its attempts, and a
// provider's restart opens its successor's source through it. A source's new input (`self.ordered(over, attach)`,
// ERNDL-1399) is another read: the window starts again from a first page, the requests asked of the input before
// dropped, and the list shows its rows until the new input's first value, then switches in one frame. Its lifecycle
// is every list's (`ListLifecycle`).

import type { Context } from "../context/index.ts";
import type { Batch, FramedOwner } from "../state/internal.ts";
import { type ListKeeping, ListLifecycle, type ListValue } from "./list-lifecycle.ts";
import type { OrderedRead } from "./list-requests.ts";
import type { ReferenceOrdered } from "./ordered-member.ts";
import type { OrderedSource } from "./ordered-source.ts";
import { type OrderedChange, OrderedWindow, type OrderedWindowOwner, type WindowFailure } from "./ordered-window.ts";
import type { Reading } from "./query-reader.ts";

/**
 * A list over an ordered member as a JSON source, read as a reader reads (`Reading`): each `read` opens a window on the
 * source the member resolves to now, from the kept end when it is the same read (the provider object, the member and
 * its order, taken when the member resolved: a restart shows the rows through it, exactly), else a first page; the list
 * switches in one frame once the window has its first value.
 */
export class OrderedList extends ListLifecycle implements Reading<OrderedSource>, OrderedWindowOwner {
	readonly #member: ReferenceOrdered;
	/** The window its value is of, and the one that replaces it once it has rows. */
	#current: OrderedWindow | undefined;
	#next: OrderedWindow | undefined;
	/** Resolves the `read` that opened the pending window once that window settled (rows, a failure, its retirement). */
	#settled: PromiseWithResolvers<void> | undefined;

	constructor(batch: Batch, owner: FramedOwner, member: ReferenceOrdered, kept: ListKeeping) {
		super(batch, owner, kept);
		this.#member = member;
	}

	/**
	 * Reads `source` from now on: a window from the kept end when the object kept one of the same read, else a first
	 * page, with the requests asked of the same read (`ListRequests.reading`). What it reads is named now that the member
	 * resolved (its reference is bound: its object's label is its params' too). The list shows its previous rows until
	 * the window has rows, then switches in one frame. Resolves once the window settled.
	 */
	read(source: OrderedSource, context: Context): Promise<void> {
		if (this.detached) return Promise.resolve();
		this.inGap = false;
		this.#next?.close();
		this.#settle();
		const read = this.#readOf(source);
		const asked = this.requests.reading(read);
		// A whole list always opens whole: an end kept by paged code before it (a reload) would cut it there.
		const kept = this.pages.kind === "whole" ? undefined : this.keptFor(read);
		const from = kept?.kind === "ordered" ? ({ kind: "end", end: kept.end } as const) : ({ kind: "first" } as const);
		const window = new OrderedWindow(source, read, this.pages, from, asked, this, context);
		this.#next = window;
		const settled = Promise.withResolvers<void>();
		this.#settled = settled;
		this.batch.within(() => window.open(), context);
		return settled.promise;
	}

	/**
	 * One `more`'s request, read from the source's current rows at the call (its place among the commits is its call,
	 * D77), of the source's input then: one that changed in this turn (a search right before) starts the source again
	 * first. Asked while no window can read it yet (a window opening or starting again for a new input, the provider
	 * restarting), it is that window's or the next one's, read when that one has rows. A list that failed rejects: with
	 * an end its request stays for the value that heals it, without one it asks nothing. A list without an end, or
	 * paused, answers at once.
	 */
	protected async ask(context: Context): Promise<null> {
		(this.#next ?? this.#current)?.source.reconcile();
		const next = this.#next;
		const window = next ?? this.#current;
		if (this.inGap) {
			await this.requests.askNext();
			return null;
		}
		const failure = this.failure;
		if (window === undefined) {
			// No window: paused (nothing to ask), or failed with nothing to extend.
			if (failure !== undefined) throw failure.error;
			return null;
		}
		if (window.opening) {
			const shown = this.requests.ask();
			window.ask();
			await shown;
			return null;
		}
		if (failure !== undefined) {
			if (window.end === undefined) throw failure.error;
			const shown = this.requests.ask();
			window.ask();
			// Rejected now, its request kept: the value that heals the list reads its page.
			this.requests.failed(failure.error);
			await shown;
			return null;
		}
		if (window.end === undefined) return null;
		const shown = this.requests.ask();
		this.batch.within(() => window.ask(), context);
		// Read at once: kept and served also when no row came (its end went, the value stays).
		this.#keep(window);
		this.requests.shown(window.took);
		await shown;
		return null;
	}

	/**
	 * A window's rows changed inside a batch: a pending one becomes current (the window before it closes: never rows of
	 * two sources); the current one's make the value, and, while no other window is pending, the end the object keeps
	 * and the requests served.
	 */
	shown(window: OrderedWindow, change: OrderedChange): void {
		if (this.detached) return;
		if (window === this.#next) this.#takeNext(window);
		else if (window !== this.#current) return;
		const value: ListValue = { rows: window.rows!, moreAfter: window.moreAfter };
		if (change.kind === "ops" && this.ready) this.update(value, change.ops);
		else this.set(value);
		// The requests are a pending window's while one is: this one's rows neither serve them nor move the kept end.
		if (this.#next !== undefined) return;
		this.#keep(window);
		this.requests.shown(window.took);
	}

	/**
	 * A window failed inside a batch: the list fails with its last rows, the waiting calls reject and their requests
	 * stay. Its source's failure the source reported once, not each list; a row of its own that could not be made (a
	 * `project` that threw) the list reports, once per failure episode, as a SQL list's mapping that throws (on a
	 * microtask, once the failing call is applied: `OrderedListOwner`). A pending
	 * window's failure fails the list too: the previous target's window closes, it may not heal it.
	 */
	failed(window: OrderedWindow, failure: WindowFailure): void {
		if (this.detached) return;
		if (window === this.#next) this.#takeNext(window);
		else if (window !== this.#current) return;
		const { error } = failure;
		if (this.#next === undefined) this.requests.failed(error);
		if (failure.kind === "source") this.quiet();
		this.failWith(error);
	}

	/**
	 * A window's source retired (its attempt ended): the list lets go of that window (and so of the source and its
	 * provider) and keeps its value, its kept end and its requests. With no other window left, it is in a gap: a `more`
	 * is the successor's, read from the kept end; a distinct pending window stays.
	 */
	retired(window: OrderedWindow): void {
		if (window === this.#next) {
			this.#next = undefined;
			this.#settle();
		} else if (window === this.#current) {
			this.#current = undefined;
		} else return;
		if (this.#next === undefined && this.#current === undefined) this.inGap = true;
	}

	/**
	 * A window's source has a new input: the window starts again as a first page of the new read, with the requests
	 * asked of it (none of the input before: they drop, their calls go on) while it is the latest window; a current one
	 * with another pending keeps nothing (the requests are the pending one's). Its value stays until the new rows.
	 */
	restarted(window: OrderedWindow): void {
		if (this.detached) return;
		const read = this.#readOf(window.source);
		if (window === (this.#next ?? this.#current)) window.restart(read, this.requests.reading(read));
		else if (window === this.#current) window.restart(read, 0);
	}

	/** Closes its windows; its value stays. */
	protected closeWindows(): void {
		this.#current?.close();
		this.#next?.close();
		this.#next = undefined;
		this.#current = undefined;
		this.#settle();
	}

	/** The pending window has its first value or failed: it is the current one now, the one before it closed. */
	#takeNext(window: OrderedWindow): void {
		this.#current?.close();
		this.#next = undefined;
		this.#current = window;
		this.#settle();
	}

	/** The pending read settled (or was overtaken): it resolves. */
	#settle(): void {
		const settled = this.#settled;
		this.#settled = undefined;
		settled?.resolve();
	}

	/**
	 * What a window on `source` reads: named now that the member resolved (its reference is bound: its object's label
	 * is its params' too), with the identity of the input the source's rows are of.
	 */
	#readOf(source: OrderedSource): OrderedRead {
		const member = this.#member;
		return {
			kind: "ordered",
			provider: member.provider,
			member: member.member,
			order: member.data,
			input: source.inputKey,
		};
	}

	/** Keeps `window`'s end as what the object restores (most changes keep the end: no new memory then). */
	#keep(window: OrderedWindow): void {
		this.keep(window.read, window.end);
	}
}
