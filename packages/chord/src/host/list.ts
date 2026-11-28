// Lists (slice 14 §4; decision "A list is its query's rows through one end", ERNDL-1177): `self.list(name, sources,
// { first })`, a named query a screen loads more of. Its value is `{ rows, moreAfter }`: the query's rows from the
// start of its order through the list's end, or all of them while it has none (`list-window.ts`). A loaded row
// leaves only when it left the query, moved behind the end, or the arguments changed (a first page); "load more"
// moves the end `first` rows on. The object keeps the end across its attempts.

import { awaitWithContext, type Context } from "../context/index.ts";
import { type FramedOwner, FramedSource } from "../state/internal.ts";
import { DecodedRows } from "../store/decoded-rows.ts";
import type { ReadSite } from "../store/open-query.ts";
import type { Position } from "../store/read-plan.ts";
import type { Order } from "../store/sql.ts";
import type { WindowFrom } from "../store/window.ts";
import { ListWindow } from "./list-window.ts";
import type { NamedTarget } from "./named-query.ts";
import type { Reading } from "./query-reader.ts";

/** What `self.list` takes besides its name and sources. */
export type ListOptions = {
	/** The rows of a page: what the first page and each `more` load. A positive integer. */
	readonly first: number;
};

/**
 * What an object keeps of a list across its attempts (a reload, a restart): nothing before its first value, else its
 * end (`undefined`: it showed the whole order), and what the end is a position of: the named query (by its
 * declaration's label), its table, the order and the arguments' canonical JSON. It goes with the object.
 */
export type ListMemory =
	| { readonly kind: "none" }
	| {
			readonly kind: "kept";
			readonly named: string;
			readonly table: string;
			readonly order: Order;
			readonly args: string;
			readonly end: Position | undefined;
	  };

/**
 * A list as a JSON source, read as a reader reads (`Reading`): each `read` opens a window for the new target, from
 * the kept end when the target is the same query, order and arguments (a restart: the rows through it, exactly), else
 * a first page; the list switches in one frame once it ran.
 */
export class List extends FramedSource implements Reading {
	readonly #site: ReadSite;
	readonly #first: number;
	/** What its object keeps of it; set as each value is adopted. */
	readonly #kept: { memory: ListMemory };
	readonly #rows = new DecodedRows();
	/** The window its value is of, and the one that replaces it once it ran. */
	#current: ListWindow | undefined;
	#next: ListWindow | undefined;
	/** The `more` calls in turn: one at a time per list. */
	#loading: Promise<unknown> = Promise.resolve();
	/** Resolved when the list has another current window, or none (a switch, a failure, its end). */
	#switched = Promise.withResolvers<void>();
	/**
	 * The `more` requests asked of it, and how many of them a run took (or were dropped: other arguments, its end):
	 * a request outlives the window it was asked of (a binding changed under it: the next window is opened with it).
	 */
	#requested = 0;
	#served = 0;
	/** What the current and the pending window were opened at: `#served` then, their `took` counts from there. */
	#currentBase = 0;
	#nextBase = 0;
	/** The `more` calls waiting for their request to be taken, by its number; made by the first. */
	#waiting: PromiseWithResolvers<void>[] | undefined;
	/** The number of the first request in `#waiting`: they are in order. */
	#firstWaiting = 0;

	constructor(site: ReadSite, owner: FramedOwner, first: number, kept: { memory: ListMemory }) {
		super(site.batch, owner);
		this.#site = site;
		this.#first = first;
		this.#kept = kept;
	}

	/**
	 * Reads `target` from now on: a window from the kept end when it is a position of the same table, order and
	 * arguments (the list's object restarted, its provider did, a binding changed), else a first page (other
	 * arguments, another order). The list shows its previous rows until the window ran, then switches in one frame.
	 * Resolves once its load settled.
	 */
	read(target: NamedTarget, context: Context): Promise<void> {
		if (this.detached) return Promise.resolve();
		this.#next?.close();
		const owner = { adopted: () => this.#adopted(window), rebound: () => this.#rebound(window) };
		const window: ListWindow = new ListWindow(this.#site, target, this.#first, owner, context);
		this.#next = window;
		const memory = this.#kept.memory;
		const same = memory.kind === "kept" && sameTarget(memory, target);
		// A first page drops the requests asked of the old one: there is nothing of it to extend.
		if (!same) this.#serve(this.#requested);
		this.#nextBase = this.#served;
		const asked = this.#requested - this.#served;
		return window.open(same ? { kind: "end", end: memory.end, asked } : FIRST);
	}

	/**
	 * What it should read cannot be read (its arguments threw, its provider refused them): a failed member with its
	 * last rows. Its windows close: neither the previous target's nor a pending one may publish or heal the failure;
	 * the next `read` does.
	 */
	fail(error: unknown, context: Context): void {
		if (this.detached) return;
		this.#close();
		this.batch.within(() => this.failWith(error), context);
	}

	/** Its attempt ended: no commit runs its window again, reads throw `error`, its watches end. */
	detach(error: Error): void {
		this.#close();
		this.end(error);
	}

	/**
	 * Loads `first` rows more behind the end and resolves once a run took the request; a run that fails meanwhile
	 * rejects it (the request stays for the run that heals the list). Calls run one at a time. A call waits while the
	 * list is about to show
	 * another window, and loads behind that: while one is pending (new arguments, a changed binding; it may not have
	 * run yet: a table it reads is held) and while the provider restarts (its query is closed, its successor's not
	 * read yet: nothing is read with the old code's statement). The caller's wait ends with `context`; the load goes
	 * on.
	 */
	more(context: Context): Promise<null> {
		const loaded = this.#loading.then(async () => {
			while (this.#next !== undefined || this.#current?.retired === true) await this.#switched.promise;
			const window = this.#current;
			// A list that failed shows no rows to extend (a new target's first run that failed: no exhaustion either).
			if (window?.failure !== undefined) throw window.failure.error;
			// Without an end there is nothing more to load.
			if (window?.moreAfter !== true) return null;
			const taken = Promise.withResolvers<void>();
			if (this.#waiting === undefined || this.#waiting.length === 0) this.#firstWaiting = this.#requested + 1;
			this.#waiting ??= [];
			this.#waiting.push(taken);
			this.#requested++;
			window.more();
			await taken.promise;
			return null;
		});
		// A failed load is its caller's; the next call runs after it either way.
		this.#loading = loaded.catch(() => {});
		return awaitWithContext(loaded, context);
	}

	#close(): void {
		this.#current?.close();
		this.#next?.close();
		this.#next = undefined;
		this.#show(undefined);
		this.#serve(this.#requested);
	}

	/** The requests through `served` were taken (or dropped): the `more` calls waiting for them go on. */
	#serve(served: number): void {
		if (served > this.#served) this.#served = served;
		const waiting = this.#waiting;
		if (waiting === undefined) return;
		while (waiting.length > 0 && this.#firstWaiting <= this.#served) {
			waiting.shift()!.resolve();
			this.#firstWaiting++;
		}
	}

	/**
	 * A run failed: the `more` calls waiting reject with its error (their rows are not shown); their requests stay
	 * asked, and the run that heals the list takes them.
	 */
	#reject(error: unknown): void {
		const waiting = this.#waiting;
		if (waiting === undefined) return;
		this.#firstWaiting += waiting.length;
		this.#waiting = undefined;
		for (const taken of waiting) taken.reject(error);
	}

	/** `window` is the current one from now on; the `more` calls waiting for another one go on. */
	#show(window: ListWindow | undefined): void {
		this.#current = window;
		this.#switched.resolve();
		this.#switched = Promise.withResolvers<void>();
	}

	/**
	 * A binding of `window`'s query changed: its target is read again as a new window from the kept end, and the list
	 * switches in one frame once it ran, as for new arguments. A current window that a pending one is about to replace
	 * is left alone: the pending one reads again for itself.
	 */
	#rebound(window: ListWindow): void {
		if (this.detached) return;
		const pending = this.#next;
		if (window === pending || (window === this.#current && pending === undefined)) {
			// A failed run fails the list, as any read's failure does; nothing awaits the load.
			void this.read(window.target, window.context);
		}
	}

	/**
	 * A run of `window` was adopted, inside a batch. A pending window becomes the current one once it ran: never rows
	 * of two targets. A failed run of it fails the list at once, and the previous target's window closes: it may not
	 * heal that failure. The current window's run makes the list's value, and its end is what the object keeps.
	 */
	#adopted(window: ListWindow): void {
		if (this.detached) return;
		if (window === this.#next) {
			if (window.failure === undefined && !window.complete) return;
			this.#current?.close();
			this.#next = undefined;
			this.#currentBase = this.#nextBase;
			this.#show(window);
			this.#rows.reset();
		} else if (window !== this.#current) return;
		const failure = window.failure;
		if (failure !== undefined) {
			this.#reject(failure.error);
			this.failWith(failure.error);
			return;
		}
		const { target } = window;
		const memory = this.#kept.memory;
		// A new memory only when it changed: most runs keep the end they had.
		if (memory.kind !== "kept" || memory.end !== window.end || !sameTarget(memory, target)) {
			const { spec } = target;
			this.#kept.memory = {
				kind: "kept",
				named: target.named,
				table: spec.table,
				order: spec.query.order,
				args: target.sharing.args,
				end: window.end,
			};
		}
		try {
			const rows = this.#rows.decode(window.rows(), target, window.context);
			this.set({ rows, moreAfter: window.moreAfter });
		} catch (error) {
			// Rows it cannot show (a mapping that throws on a loaded row): the `more` calls waiting were not served.
			this.#reject(error);
			this.failWith(error);
			return;
		}
		// Served once the list shows the rows: a request a run took is not shown before its rows are decoded.
		this.#serve(this.#currentBase + window.took);
	}
}

/**
 * Whether the end `memory` kept is a position of `target`: the same named query, table, order and arguments. A
 * window of it opens from that end, one of another target at a first page.
 */
function sameTarget(memory: Extract<ListMemory, { readonly kind: "kept" }>, target: NamedTarget): boolean {
	const { table, query } = target.spec;
	return (
		memory.named === target.named &&
		memory.table === table &&
		memory.args === target.sharing.args &&
		memory.order.direction === query.order.direction &&
		memory.order.columns.length === query.order.columns.length &&
		memory.order.columns.every((name, at) => query.order.columns[at] === name)
	);
}

const FIRST: WindowFrom = { kind: "first" };
