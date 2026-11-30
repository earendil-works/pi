// Lists (slice 14 §4; decision "A list is its query's rows through one end", ERNDL-1177): `self.list(name, sources,
// { first })`, a named query a screen loads more of. Its value is `{ rows, moreAfter }`: the query's rows from the
// start of its order through the list's end, or all of them while it has none (`list-window.ts`). A loaded row
// leaves only when it left the query, moved behind the end, or the arguments changed (a first page); "load more"
// moves the end `first` rows on. The object keeps the end across its attempts.

import { awaitWithContext, type Context } from "../context/index.ts";
import type { OrderedEnd } from "../contracts/internal.ts";
import type { Op } from "../delta/index.ts";
import type { JsonValue } from "../json.ts";
import { type Batch, type FramedOwner, FramedSource } from "../state/internal.ts";
import { DecodedRows } from "../store/decoded-rows.ts";
import type { ReadSite } from "../store/open-query.ts";
import type { Position, StoredRead } from "../store/read-plan.ts";
import type { WindowChange } from "../store/window.ts";
import { spliced } from "../store/window-rows.ts";
import { spliceOps } from "./list-ops.ts";
import {
	type KeptEnd,
	ListRequests,
	type OrderedRead,
	type QueryRead,
	type ReadKey,
	readKeyOf,
	sameRead,
} from "./list-requests.ts";
import { ListWindow } from "./list-window.ts";
import type { NamedQueryHandle, NamedTarget } from "./named-query.ts";
import type { Reading } from "./query-reader.ts";

/** What `self.list` takes besides its name and sources. */
export type ListOptions = {
	/** The rows of a page: what the first page and each `more` load. A positive integer. */
	readonly first: number;
};

/**
 * What an object keeps of a list across its attempts (a reload, a restart): nothing before its first value, else its
 * end (`undefined`: it showed the whole order) and what the end is a position of (`KeptEnd`). It goes with the object.
 */
export type ListMemory = { readonly kind: "none" } | KeptEnd;

/**
 * What a list is told of itself besides its read: its name, its page size, what its object keeps of it, and whether its
 * attempt still serves.
 */
export type ListKeeping = {
	readonly name: string;
	readonly first: number;
	readonly memory: { memory: ListMemory };
	readonly serving: () => boolean;
};

/** Nothing kept: a list before its first value, or paused. */
const NO_MEMORY: ListMemory = { kind: "none" };

/**
 * What every list has, over a named query (`List`) or an ordered member (`OrderedList`; D241): its name and page size,
 * its `more` requests, the end its object keeps, whether what it reads stopped serving, and its lifecycle (a failure of
 * what it reads, a retirement, a pause, its attempt's end, the wait of a `more`). Each kind keeps its windows
 * (`closeWindows`), how it reads, and how a `more` is asked of its windows (`ask`).
 */
export abstract class ListLifecycle extends FramedSource {
	/** Its name in its object (`self.list(name, …)`). */
	readonly name: string;
	/** The rows of a page. */
	protected readonly first: number;
	/** Its `more` requests: what they were asked of, and what its windows took. */
	protected readonly requests = new ListRequests();
	/**
	 * Whether what it reads stopped serving (`retire`, a source's attempt ended) and no read replaced it since: it has no
	 * window then, and a `more` is the next window's.
	 */
	protected inGap = false;
	/** What its object keeps of it; set each time it shows rows. */
	readonly #kept: { memory: ListMemory };
	/** Whether its attempt still serves (not sealed): a pause forgets the kept end only then (a successor reads it). */
	readonly #serving: () => boolean;

	constructor(batch: Batch, owner: FramedOwner, kept: ListKeeping) {
		super(batch, owner);
		this.name = kept.name;
		this.first = kept.first;
		this.#kept = kept.memory;
		this.#serving = kept.serving;
	}

	/**
	 * What it should read cannot be read (its arguments threw, its provider refused them or failed): a failed member with
	 * its last rows. Its windows close: neither the previous target's nor a pending one may publish or heal the failure;
	 * the next `read` does. The `more` calls waiting reject; their requests stay for a window of the same read.
	 */
	fail(error: unknown, context: Context): void {
		if (this.detached) return;
		this.requests.failed(error);
		this.closeWindows();
		// A failure replaces a gap: a `more` from now on is the failed list's (design §11), not a successor's.
		this.inGap = false;
		this.batch.within(() => this.failWith(error), context);
	}

	/**
	 * What it reads stopped serving (a facade on its path stopped, a source's attempt ended): it lets go of its windows
	 * (and so of what they read) and keeps its value, its kept end and its requests; a `more` from now on is the next
	 * window's, which reads from the kept end.
	 */
	retire(): void {
		this.closeWindows();
		this.inGap = true;
	}

	/**
	 * Nothing follows it (ERNDL-1242; list design D3, a list nobody follows has no window): its windows close, its requests
	 * drop (waiting `more` calls answer `null`, and so do later ones: no gap is kept), its object keeps no end (it comes
	 * back as a first page; a sealed attempt's list leaves the end to its successor) and its value goes.
	 */
	pause(): void {
		if (this.detached) return;
		this.closeWindows();
		this.requests.ended();
		this.inGap = false;
		if (this.#serving()) this.#kept.memory = NO_MEMORY;
		this.vacate();
	}

	/** Its attempt ended: its windows close, reads throw `error`, its watches end. */
	detach(error: Error): void {
		this.closeWindows();
		this.requests.ended();
		this.end(error);
	}

	/**
	 * Asks for `first` rows more behind the end and resolves once the list shows them (or switched to another read, or
	 * ended): each kind's `ask`. The caller's wait ends with `context`; the request goes on.
	 */
	more(context: Context): Promise<null> {
		return awaitWithContext(this.ask(context), context);
	}

	/** The end its object kept, when it is a position of `read` (the same read: an end of one is a position of the other). */
	protected keptFor(read: ReadKey): KeptEnd | undefined {
		const memory = this.#kept.memory;
		return memory.kind !== "none" && sameRead(memory.read, read) ? memory : undefined;
	}

	/** Keeps `end`, a position of `read`, as what its object restores; a new memory only when it changed. */
	protected keep(read: QueryRead, end: Position | undefined): void;
	protected keep(read: OrderedRead, end: OrderedEnd | undefined): void;
	protected keep(read: ReadKey, end: Position | OrderedEnd | undefined): void {
		const memory = this.#kept.memory;
		if (memory.kind === read.kind && memory.end === end && sameRead(memory.read, read)) return;
		// The overloads pair a read with an end of its kind.
		this.#kept.memory = { kind: read.kind, read, end } as KeptEnd;
	}

	/** Closes its windows (no window reads anything more for it). */
	protected abstract closeWindows(): void;

	/** One `more`'s request, asked of its windows; resolves once the list shows its rows. */
	protected abstract ask(context: Context): Promise<null>;
}

/** A list's value: its rows, and whether rows may follow them. */
export type ListValue = { readonly rows: JsonValue[]; readonly moreAfter: boolean };

/** What a list's value shows: a value made of the rows of `stored`, a run of `window`. */
type Shown = { readonly window: ListWindow; readonly stored: readonly StoredRead[]; readonly value: ListValue };

/**
 * A list as a JSON source, read as a reader reads (`Reading`): each `read` opens a window for the new target, from
 * the kept end when the target is the same read (query, order and arguments: a restart shows the rows through it,
 * exactly), else a first page; the list switches in one frame once it ran.
 */
export class List extends ListLifecycle implements Reading<NamedTarget> {
	readonly #site: ReadSite;
	/** The named query it reads, as its reader holds it: which query that is (`QueryIdentity`). */
	readonly #handle: NamedQueryHandle;
	readonly #rows = new DecodedRows();
	/** What its value shows, while it has one from a window: a window run spliced from those rows changes it by ops. */
	#shown: Shown | undefined;
	/** The window its value is of, and the one that replaces it once it ran. */
	#current: ListWindow | undefined;
	#next: ListWindow | undefined;

	constructor(site: ReadSite, owner: FramedOwner, handle: NamedQueryHandle, kept: ListKeeping) {
		super(site.batch, owner, kept);
		this.#site = site;
		this.#handle = handle;
	}

	/**
	 * Reads `target` from now on: a window from the kept end when that end is a position of the same read (the list's
	 * object restarted, its provider did, a binding changed), else a first page (other arguments, another order, another
	 * query), with the requests asked of the same read (`ListRequests.reading`). The list shows its previous rows until
	 * the window ran, then switches in one frame. Resolves once its load settled.
	 */
	read(target: NamedTarget, context: Context): Promise<void> {
		if (this.detached) return Promise.resolve();
		this.inGap = false;
		this.#next?.close();
		const owner = {
			adopted: (change: WindowChange | undefined) => this.#adopted(window, change),
			rebound: () => this.#rebound(window),
		};
		// Which query it reads now: its provider is live (a target was built).
		const read = readKeyOf(target, this.#handle.identity());
		const window: ListWindow = new ListWindow(this.#site, target, read, this.first, owner, context);
		this.#next = window;
		const asked = this.requests.reading(read);
		const kept = this.keptFor(read);
		return window.open(kept?.kind === "query" ? { kind: "end", end: kept.end, asked } : { kind: "first", asked });
	}

	/**
	 * One `more`'s request, asked of the window it is called on, as it is called (two calls on A are A's, whatever the
	 * list reads by the time a load runs); the window's loads run one at a time; resolves once the list shows its rows.
	 * A list that failed with nothing to extend (no end, no window) rejects with its error at once and keeps no
	 * request; a call waiting when the list fails, or asking of a failed list that has an end, rejects with the failure
	 * while its request stays: the run that heals the list, or a window of the same read, takes it. A call asked while a
	 * new window is pending is that window's (its first run takes it); one asked while the provider restarts is its
	 * successor's.
	 */
	protected async ask(): Promise<null> {
		const window = this.#next ?? this.#current;
		if (this.inGap || window?.retired === true) {
			// What it reads retired: a closed query reads nothing; the successor's first window takes the request.
			await this.requests.askNext();
			return null;
		}
		if (this.#next === undefined && window?.moreAfter !== true) {
			// Nothing to extend: no end (a list that shows everything, or one whose rows failed before it had an end).
			const failure = this.failure;
			if (failure !== undefined) throw failure.error;
			return null;
		}
		const shown = this.requests.ask();
		window!.more();
		await shown;
		return null;
	}

	/**
	 * Closes its windows and lets go of what its value was made from (the rows it showed, their decoding): a closed
	 * window and its provider's query are not kept by a failed or ended list, which keeps its last value alone.
	 */
	protected closeWindows(): void {
		this.#current?.close();
		this.#next?.close();
		this.#next = undefined;
		this.#current = undefined;
		this.#shown = undefined;
		this.#rows.reset();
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
	 * A run of `window` was adopted, inside a batch (`change`: how its rows came from the rows before; `undefined`: it
	 * failed). A pending window becomes the current one once it ran: never rows of two targets. A failed run of it
	 * fails the list at once, and the previous target's window closes: it may not heal that failure. The current
	 * window's run makes the list's value; while no other window is pending, its end is what the object keeps and its
	 * requests are served.
	 */
	#adopted(window: ListWindow, change: WindowChange | undefined): void {
		if (this.detached) return;
		if (window === this.#next) {
			if (window.failure === undefined && !window.complete) return;
			this.#current?.close();
			this.#next = undefined;
			this.#current = window;
			// What the value was made from goes with the window it was of (also when the new one failed).
			this.#shown = undefined;
			this.#rows.reset();
		} else if (window !== this.#current) return;
		// The requests are a pending window's while one is: this one's runs neither serve nor fail them.
		const latest = this.#next === undefined;
		const failure = window.failure;
		if (failure !== undefined) {
			if (latest) this.#failed(window, failure.error);
			this.failWith(failure.error);
			return;
		}
		let value: ListValue;
		let ops: Op[] | undefined;
		try {
			({ value, ops } = this.#valueOf(window, change));
		} catch (error) {
			// Rows it cannot show (a mapping that throws on a loaded row): the `more` calls waiting were not served, and
			// the object keeps the end it showed last (with the requests served then).
			if (latest) this.#failed(window, error);
			this.failWith(error);
			return;
		}
		this.#shown = { window, stored: window.rows(), value };
		if (ops === undefined) this.set(value);
		else this.update(value, ops);
		if (!latest) return;
		window.resumeLoads();
		// One checkpoint, once the list shows the rows: the end the object keeps and the requests served by it.
		this.#keep(window);
		this.requests.shown(window.took);
	}

	/**
	 * Its next value, of `window`'s last run: when that run spliced the rows its value shows (`change`), the value
	 * changed by the splices and the ops that make it of the value shown (only the splices' rows decoded, D61); else
	 * the rows decoded whole. A row the mapping cannot read throws.
	 */
	#valueOf(
		window: ListWindow,
		change: WindowChange | undefined,
	): { readonly value: ListValue; readonly ops: Op[] | undefined } {
		const shown = this.#shown;
		const moreAfter = window.moreAfter;
		if (change?.kind !== "spliced" || shown?.window !== window || shown.stored !== change.base) {
			// The keys' identities the run made (a key of several columns), shared with the window's maps.
			const ids = change?.kind === "whole" ? change.ids : undefined;
			const rows = this.#rows.decode(window.rows(), window.target, window.context, ids);
			return { value: { rows, moreAfter }, ops: undefined };
		}
		const { splices } = change;
		const inserted = this.#rows.spliced(splices, window.target, window.context);
		const before = shown.value.rows;
		const keys = window.keys;
		const ops: Op[] = [];
		let shift = 0;
		for (let at = 0; at < splices.length; at++) {
			const splice = splices[at]!;
			const put = inserted[at]!;
			spliceOps(splice, keys, before, put, splice.at + shift, ops);
			shift += put.length - splice.removed.length;
		}
		if (moreAfter !== shown.value.moreAfter) ops.push(["s", ["moreAfter"], moreAfter]);
		return { value: { rows: spliced(before, splices, (at) => inserted[at]!), moreAfter }, ops };
	}

	/**
	 * `window`'s run or its rows failed while its requests are the list's: the waiting calls reject (their requests
	 * stay), and the loads queued for them take nothing while the list stays failed (design §11: a commit's run that heals
	 * it lets them read at their place).
	 */
	#failed(window: ListWindow, error: unknown): void {
		this.requests.failed(error);
		window.suspendLoads();
	}

	/** Keeps `window`'s end as what the object restores (most runs keep the end: no new memory then). */
	#keep(window: ListWindow): void {
		this.keep(window.read, window.end);
	}
}
