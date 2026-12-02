// Lists (slice 14 §4; decision "A list is its query's rows through one end", ERNDL-1177): `self.list(name, sources,
// { first })`, a named query a screen loads more of. Its value is `{ rows, moreAfter }`: the query's rows from the
// start of its order through the list's end, or all of them while it has none (`list-window.ts`). A loaded row
// leaves only when it left the query, moved behind the end, or the arguments changed (a first page); "load more"
// moves the end `first` rows on. The object keeps the end across its attempts. Its lifecycle is every list's
// (`list-lifecycle.ts`).

import type { Context } from "../context/index.ts";
import type { Op } from "../delta/index.ts";
import type { FramedOwner } from "../state/internal.ts";
import { DecodedRows } from "../store/decoded-rows.ts";
import type { ReadSite } from "../store/open-query.ts";
import type { StoredRead } from "../store/read-plan.ts";
import type { WindowChange } from "../store/window.ts";
import { spliced } from "../store/window-rows.ts";
import { type ListKeeping, ListLifecycle, type ListValue } from "./list-lifecycle.ts";
import { spliceOps } from "./list-ops.ts";
import { readKeyOf } from "./list-requests.ts";
import { ListWindow } from "./list-window.ts";
import type { NamedQueryHandle, NamedTarget } from "./named-query.ts";
import type { Reading } from "./query-reader.ts";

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
		const window: ListWindow = new ListWindow(this.#site, target, read, this.pages, owner, context);
		this.#next = window;
		const asked = this.requests.reading(read);
		// A whole list always opens whole: an end kept by paged code before it (a reload) would cut it there.
		const kept = this.pages.kind === "whole" ? undefined : this.keptFor(read);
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
