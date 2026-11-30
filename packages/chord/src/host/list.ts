// Lists (slice 14 §4; decision "A list is its query's rows through one end", ERNDL-1177): `self.list(name, sources,
// { first })`, a named query a screen loads more of. Its value is `{ rows, moreAfter }`: the query's rows from the
// start of its order through the list's end, or all of them while it has none (`list-window.ts`). A loaded row
// leaves only when it left the query, moved behind the end, or the arguments changed (a first page); "load more"
// moves the end `first` rows on. The object keeps the end across its attempts.

import { awaitWithContext, type Context } from "../context/index.ts";
import { diffRevisions, type Op, opAt } from "../delta/index.ts";
import type { JsonValue } from "../json.ts";
import { type FramedOwner, FramedSource } from "../state/internal.ts";
import { DecodedRows } from "../store/decoded-rows.ts";
import type { ReadSite } from "../store/open-query.ts";
import { identity, type StoredRead } from "../store/read-plan.ts";
import type { WindowChange } from "../store/window.ts";
import { spliced, type WindowSplice } from "../store/window-rows.ts";
import { type KeptEnd, ListRequests, readKeyOf, sameRead } from "./list-requests.ts";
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
 * end (`undefined`: it showed the whole order) and what the end is a position of (`ReadKey`). It goes with the object.
 */
export type ListMemory = { readonly kind: "none" } | ({ readonly kind: "kept" } & KeptEnd);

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

/** A list's value: its rows, and whether rows may follow them. */
type ListValue = { readonly rows: JsonValue[]; readonly moreAfter: boolean };

/** What a list's value shows: a value made of the rows of `stored`, a run of `window`. */
type Shown = { readonly window: ListWindow; readonly stored: readonly StoredRead[]; readonly value: ListValue };

/**
 * A list as a JSON source, read as a reader reads (`Reading`): each `read` opens a window for the new target, from
 * the kept end when the target is the same read (query, order and arguments: a restart shows the rows through it,
 * exactly), else a first page; the list switches in one frame once it ran.
 */
export class List extends FramedSource implements Reading {
	/** Its name in its object (`self.list(name, …)`). */
	readonly name: string;
	readonly #site: ReadSite;
	readonly #first: number;
	/** The named query it reads, as its reader holds it: which query that is (`QueryIdentity`). */
	readonly #handle: NamedQueryHandle;
	/** What its object keeps of it; set each time it shows rows. */
	readonly #kept: { memory: ListMemory };
	/** Whether its attempt still serves (not sealed): a pause forgets the kept end only then (a successor reads it). */
	readonly #serving: () => boolean;
	readonly #rows = new DecodedRows();
	/** What its value shows, while it has one from a window: a window run spliced from those rows changes it by ops. */
	#shown: Shown | undefined;
	/** The window its value is of, and the one that replaces it once it ran. */
	#current: ListWindow | undefined;
	#next: ListWindow | undefined;
	/** Its `more` requests: what they were asked of, and what its windows took. */
	readonly #requests = new ListRequests();
	/**
	 * Whether what it reads stopped serving (`retire`) and no read replaced it since: it has no window then, and a `more`
	 * is the next window's.
	 */
	#retired = false;

	constructor(site: ReadSite, owner: FramedOwner, handle: NamedQueryHandle, kept: ListKeeping) {
		super(site.batch, owner);
		this.name = kept.name;
		this.#site = site;
		this.#handle = handle;
		this.#first = kept.first;
		this.#kept = kept.memory;
		this.#serving = kept.serving;
	}

	/**
	 * Reads `target` from now on: a window from the kept end when that end is a position of the same read (the list's
	 * object restarted, its provider did, a binding changed), else a first page (other arguments, another order, another
	 * query), with the requests asked of the same read (`ListRequests.reading`). The list shows its previous rows until
	 * the window ran, then switches in one frame. Resolves once its load settled.
	 */
	read(target: NamedTarget, context: Context): Promise<void> {
		if (this.detached) return Promise.resolve();
		this.#retired = false;
		this.#next?.close();
		const owner = {
			adopted: (change: WindowChange | undefined) => this.#adopted(window, change),
			rebound: () => this.#rebound(window),
		};
		// Which query it reads now: its provider is live (a target was built).
		const read = readKeyOf(target, this.#handle.identity());
		const window: ListWindow = new ListWindow(this.#site, target, read, this.#first, owner, context);
		this.#next = window;
		const asked = this.#requests.reading(read);
		const memory = this.#kept.memory;
		const restored = memory.kind === "kept" && sameRead(memory.read, read);
		return window.open(restored ? { kind: "end", end: memory.end, asked } : { kind: "first", asked });
	}

	/**
	 * What it should read cannot be read (its arguments threw, its provider refused them): a failed member with its
	 * last rows. Its windows close: neither the previous target's nor a pending one may publish or heal the failure;
	 * the next `read` does. The `more` calls waiting reject; their requests stay for a window of the same read.
	 */
	fail(error: unknown, context: Context): void {
		if (this.detached) return;
		this.#requests.failed(error);
		this.#closeWindows();
		// A failure replaces a gap: a `more` from now on is the failed list's (design §11), not a successor's.
		this.#retired = false;
		this.batch.within(() => this.failWith(error), context);
	}

	/**
	 * What it reads stopped serving (a facade on its path stopped): it lets go of its windows (their queries, rows and
	 * decoding: a run they computed before adopts into nothing) and keeps its value, its kept end and its requests; a
	 * `more` from now on is the next window's, which reads from the kept end.
	 */
	retire(): void {
		this.#closeWindows();
		this.#retired = true;
	}

	/**
	 * Nothing follows it (ERNDL-1242; list design D3, a list nobody follows has no window): its windows close (their
	 * reads leave the store's index), its requests drop (waiting `more` calls answer `null`), its object keeps no end
	 * (it comes back as a first page; a sealed attempt's list leaves the end to its successor) and its value goes.
	 */
	pause(): void {
		if (this.detached) return;
		this.#closeWindows();
		this.#requests.ended();
		if (this.#serving()) this.#kept.memory = NO_MEMORY;
		this.vacate();
	}

	/** Its attempt ended: no commit runs its window again, reads throw `error`, its watches end. */
	detach(error: Error): void {
		this.#closeWindows();
		this.#requests.ended();
		this.end(error);
	}

	/**
	 * Asks for `first` rows more behind the end and resolves once the list shows them (or switched to another read, or
	 * ended). The request is asked of the window it was called on, as it is called (two calls on A are A's, whatever
	 * the list reads by the time a load runs); the window's loads run one at a time. A list that failed with nothing to
	 * extend (no end, no window) rejects with its error at once and keeps no request; a call waiting when the list
	 * fails, or asking of a failed list that has an end, rejects with the failure while its request stays: the run that
	 * heals the list, or a window of the same read, takes it. A call asked while a new window is pending is that
	 * window's (its first run takes it); one asked while the provider restarts is its successor's. The caller's wait
	 * ends with `context`; the load goes on.
	 */
	more(context: Context): Promise<null> {
		return awaitWithContext(this.#ask(), context);
	}

	/** One `more`'s request, asked of the window it is called on; resolves once the list shows its rows. */
	async #ask(): Promise<null> {
		const window = this.#next ?? this.#current;
		if (this.#retired || window?.retired === true) {
			// What it reads retired: a closed query reads nothing; the successor's first window takes the request.
			await this.#requests.askNext();
			return null;
		}
		if (this.#next === undefined && window?.moreAfter !== true) {
			// Nothing to extend: no end (a list that shows everything, or one whose rows failed before it had an end).
			const failure = this.failure;
			if (failure !== undefined) throw failure.error;
			return null;
		}
		const shown = this.#requests.ask();
		window!.more();
		await shown;
		return null;
	}

	/**
	 * Closes its windows and lets go of what its value was made from (the rows it showed, their decoding): a closed
	 * window and its provider's query are not kept by a failed or ended list, which keeps its last value alone.
	 */
	#closeWindows(): void {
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
		this.#requests.shown(window.took);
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
		const key = window.target.spec.query.table.key;
		const ops: Op[] = [];
		let shift = 0;
		for (let at = 0; at < splices.length; at++) {
			const splice = splices[at]!;
			const put = inserted[at]!;
			spliceOps(splice, before, put, key, splice.at + shift, ops);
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
		this.#requests.failed(error);
		window.suspendLoads();
	}

	/** Keeps `window`'s end as what the object restores; a new memory only when it changed (most runs keep the end). */
	#keep(window: ListWindow): void {
		const memory = this.#kept.memory;
		if (memory.kind === "kept" && memory.end === window.end && sameRead(memory.read, window.read)) return;
		this.#kept.memory = { kind: "kept", read: window.read, end: window.end };
	}
}

/**
 * The ops of one splice of a list's rows at `index` of its value (`before`: the value's rows, `put`: the rows the splice
 * puts in, decoded). The rows that stay where they stand (`staying`) send their own diff at `["rows", i]`, none when
 * one decodes to the same row; the other rows taken out and put in (rows gone, new rows, rows that moved past the ones
 * that stay) are splices, the ones next to each other in one op.
 */
function spliceOps(
	splice: WindowSplice,
	before: readonly JsonValue[],
	put: JsonValue[],
	key: readonly string[],
	index: number,
	ops: Op[],
): void {
	const removed = splice.removed.length;
	if (removed === 0 || put.length === 0) {
		// Only rows gone or only new rows (most splices): nothing stays.
		ops.push(["p", ["rows"], index, removed, put]);
		return;
	}
	if (removed === 1 && put.length === 1) {
		// One row out and one in where it stood (an edit in place, most often): it stays when it is of the same key.
		const { ids, inserted } = splice;
		const id = ids === undefined ? identity(key, inserted[0]!) : ids[0];
		if (identity(key, splice.removed[0]!) === id) stayOps(before[splice.at]!, put[0]!, index, ops);
		else ops.push(["p", ["rows"], index, 1, put]);
		return;
	}
	const stays = staying(splice, key);
	let pending: { at: number; removed: number; rows: JsonValue[] } | undefined;
	const flush = () => {
		if (pending !== undefined) ops.push(["p", ["rows"], pending.at, pending.removed, pending.rows]);
		pending = undefined;
	};
	let o = 0;
	let i = 0;
	let at = index;
	while (o < removed || i < put.length) {
		if (o < removed && stays[o] === GOES) {
			pending ??= { at, removed: 0, rows: [] };
			pending.removed++;
			o++;
		} else if (o === removed || stays[o] !== i) {
			// Put in before the next row that stays: rows that stay keep their order, so this one does not stay.
			pending ??= { at, removed: 0, rows: [] };
			pending.rows.push(put[i]!);
			i++;
			at++;
		} else {
			flush();
			stayOps(before[splice.at + o]!, put[i]!, at, ops);
			o++;
			i++;
			at++;
		}
	}
	flush();
}

/** The ops of a row that stays at `at`: its own diff, nothing when it decodes to the same row. */
function stayOps(was: JsonValue, now: JsonValue, at: number, ops: Op[]): void {
	if (was !== now) for (const op of diffRevisions(was, now)) ops.push(opAt(["rows", at], op));
}

/** A row taken out that does not stay (`staying`). */
const GOES = -1;

/**
 * Which rows a splice takes out stay where they stand: for each, the index of the row of its key the splice puts in, or
 * `GOES`. The most rows that keep their order relative to each other stay: the longest run of rows put in whose places
 * before rise (patience sorting, O(k log k) for the splice's k rows); a row that moved past them goes and comes back.
 */
function staying({ removed, inserted, ids }: WindowSplice, key: readonly string[]): Int32Array {
	const stays = new Int32Array(removed.length).fill(GOES);
	const outAt = new Map<unknown, number>();
	for (let o = 0; o < removed.length; o++) outAt.set(identity(key, removed[o]!), o);
	// Per row put in: its key's place before (or `GOES`), and the row before it in the best run it ends.
	const from = new Int32Array(inserted.length).fill(GOES);
	const previous = new Int32Array(inserted.length).fill(GOES);
	// `ends[n]`: the row put in that ends the best run of n + 1 rows found so far (the one whose place is lowest).
	const ends: number[] = [];
	for (let i = 0; i < inserted.length; i++) {
		const place = outAt.get(ids === undefined ? identity(key, inserted[i]!) : ids[i]);
		if (place === undefined) continue;
		from[i] = place;
		let low = 0;
		let high = ends.length;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (from[ends[middle]!]! < place) low = middle + 1;
			else high = middle;
		}
		if (low > 0) previous[i] = ends[low - 1]!;
		ends[low] = i;
	}
	for (let i = ends.length === 0 ? GOES : ends[ends.length - 1]!; i !== GOES; i = previous[i]!) stays[from[i]!] = i;
	return stays;
}
