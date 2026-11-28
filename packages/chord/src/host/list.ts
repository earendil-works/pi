// Lists (slice 14 §4; decision "A list is its query's rows through one end", ERNDL-1177): `self.list(name, sources,
// { first })`, a named query a screen loads more of. Its value is `{ rows, moreAfter }`: the query's rows from the
// start of its order through the list's end, or all of them while it has none (`list-window.ts`). A loaded row
// leaves only when it left the query, moved behind the end, or the arguments changed (a first page); "load more"
// moves the end `first` rows on. The object keeps the end across its attempts.

import { awaitWithContext, type Context } from "../context/index.ts";
import type { JsonValue } from "../json.ts";
import { type FramedOwner, FramedSource } from "../state/internal.ts";
import { DecodedRows } from "../store/decoded-rows.ts";
import type { ReadSite } from "../store/open-query.ts";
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
 * A list as a JSON source, read as a reader reads (`Reading`): each `read` opens a window for the new target, from
 * the kept end when the target is the same read (query, order and arguments: a restart shows the rows through it,
 * exactly), else a first page; the list switches in one frame once it ran.
 */
export class List extends FramedSource implements Reading {
	readonly #site: ReadSite;
	readonly #first: number;
	/** The named query it reads, as its reader holds it: which query that is (`QueryIdentity`). */
	readonly #handle: NamedQueryHandle;
	/** What its object keeps of it; set each time it shows rows. */
	readonly #kept: { memory: ListMemory };
	readonly #rows = new DecodedRows();
	/** The window its value is of, and the one that replaces it once it ran. */
	#current: ListWindow | undefined;
	#next: ListWindow | undefined;
	/** The `more` calls in turn: one at a time per list. */
	#loading: Promise<unknown> = Promise.resolve();
	/** Its `more` requests: what they were asked of, and what its windows took. */
	readonly #requests = new ListRequests();

	constructor(
		site: ReadSite,
		owner: FramedOwner,
		handle: NamedQueryHandle,
		first: number,
		kept: { memory: ListMemory },
	) {
		super(site.batch, owner);
		this.#site = site;
		this.#handle = handle;
		this.#first = first;
		this.#kept = kept;
	}

	/**
	 * Reads `target` from now on: a window from the kept end when that end is a position of the same read (the list's
	 * object restarted, its provider did, a binding changed), else a first page (other arguments, another order, another
	 * query), with the requests asked of the same read (`ListRequests.reading`). The list shows its previous rows until
	 * the window ran, then switches in one frame. Resolves once its load settled.
	 */
	read(target: NamedTarget, context: Context): Promise<void> {
		if (this.detached) return Promise.resolve();
		this.#next?.close();
		const owner = { adopted: () => this.#adopted(window), rebound: () => this.#rebound(window) };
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
		this.batch.within(() => this.failWith(error), context);
	}

	/** Its attempt ended: no commit runs its window again, reads throw `error`, its watches end. */
	detach(error: Error): void {
		this.#closeWindows();
		this.#requests.ended();
		this.end(error);
	}

	/**
	 * Asks for `first` rows more behind the end and resolves once the list shows them (or switched to another read, or
	 * ended). A list that failed with nothing to extend (no end, no window) rejects with its error at once and keeps no
	 * request; a call waiting when the list fails, or asking of a failed list that has an end, rejects with the failure
	 * while its request stays: the run that heals the list, or a window of the same read, takes it. A call asked while
	 * a new window is pending is that window's (its first run takes it); one asked while the provider restarts is its
	 * successor's. Calls run one at a time. The caller's wait ends with `context`; the load goes on.
	 */
	more(context: Context): Promise<null> {
		const loaded = this.#loading.then(async () => {
			const window = this.#next ?? this.#current;
			const failure = this.failure;
			if (window?.retired === true) {
				// Its provider retired: its closed query reads nothing; the successor's first window takes the request.
				await this.#requests.askNext();
				return null;
			}
			if (this.#next === undefined && window?.moreAfter !== true) {
				// Nothing to extend: no end (a list that shows everything, or one whose rows failed before it had an end).
				if (failure !== undefined) throw failure.error;
				return null;
			}
			const shown = this.#requests.ask();
			window!.more();
			await shown;
			return null;
		});
		// A failed load is its caller's; the next call runs after it either way.
		this.#loading = loaded.catch(() => {});
		return awaitWithContext(loaded, context);
	}

	#closeWindows(): void {
		this.#current?.close();
		this.#next?.close();
		this.#next = undefined;
		this.#current = undefined;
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
	 * heal that failure. The current window's run makes the list's value; while no other window is pending, its end
	 * is what the object keeps and its requests are served.
	 */
	#adopted(window: ListWindow): void {
		if (this.detached) return;
		if (window === this.#next) {
			if (window.failure === undefined && !window.complete) return;
			this.#current?.close();
			this.#next = undefined;
			this.#current = window;
			this.#rows.reset();
		} else if (window !== this.#current) return;
		// The requests are a pending window's while one is: this one's runs neither serve nor fail them.
		const latest = this.#next === undefined;
		const failure = window.failure;
		if (failure !== undefined) {
			if (latest) this.#requests.failed(failure.error);
			this.failWith(failure.error);
			return;
		}
		let rows: JsonValue[];
		try {
			rows = this.#rows.decode(window.rows(), window.target, window.context);
		} catch (error) {
			// Rows it cannot show (a mapping that throws on a loaded row): the `more` calls waiting were not served, and
			// the object keeps the end it showed last (with the requests served then).
			if (latest) this.#requests.failed(error);
			this.failWith(error);
			return;
		}
		this.set({ rows, moreAfter: window.moreAfter });
		if (!latest) return;
		// One checkpoint, once the list shows the rows: the end the object keeps and the requests served by it.
		this.#keep(window);
		this.#requests.shown(window.took);
	}

	/** Keeps `window`'s end as what the object restores; a new memory only when it changed (most runs keep the end). */
	#keep(window: ListWindow): void {
		const memory = this.#kept.memory;
		if (memory.kind === "kept" && memory.end === window.end && sameRead(memory.read, window.read)) return;
		this.#kept.memory = { kind: "kept", read: window.read, end: window.end };
	}
}
