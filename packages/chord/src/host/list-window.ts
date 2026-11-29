// A list's window on one target (decision "A list is its query's rows through one end", ERNDL-1177): the open query
// of the list's named query and arguments, and its one read, a window (`store/window.ts`): the rows from the start of
// the order through the list's end, or all of them while it has none. A run is the whole value: nothing is cut,
// merged or patched, and `more` moves the end `first` rows on.

import { type Context, withAbortSignal } from "../context/index.ts";
import { OpenQuery, type OpenRead, type ReadSite } from "../store/open-query.ts";
import type { ReadRun } from "../store/read.ts";
import type { Position, StoredRead } from "../store/read-plan.ts";
import type { WindowChange, WindowFrom, WindowOutcome } from "../store/window.ts";
import type { ReadKey } from "./list-requests.ts";
import type { NamedTarget } from "./named-query.ts";

/** Who a window tells: its list. */
export type WindowOwner = {
	/** A run was adopted; called inside a batch. */
	adopted(): void;
	/** A binding of its query changed (rows and order may be others): its list reads the target again. */
	rebound(): void;
};

/** The window of a list for one target (a query and its arguments). */
export class ListWindow {
	readonly target: NamedTarget;
	/** What it reads: the named query (by its list's reader's path), table, order and arguments. */
	readonly read: ReadKey;
	readonly #query: OpenQuery;
	readonly #first: number;
	readonly #owner: WindowOwner;
	/**
	 * Aborts its loads when it closes: a load of a window another one replaced (other arguments) that fails late is
	 * no failure of the store (the guarded read takes an aborted read's error as the caller's).
	 */
	readonly #cancel = new AbortController();
	/** Its query's context under its own signal: what its loads run under. */
	readonly #loads: Context;
	#read: OpenRead | undefined;
	#rows: readonly StoredRead[] | undefined;
	/** How its last run's rows came from the rows before: whole, or the rows before changed by splices. */
	#change: WindowChange | undefined;
	#end: Position | undefined;
	#failure: { readonly error: unknown } | undefined;
	/** Set while a load runs (`#load`): a request or an adoption meanwhile loads again after it, not beside it. */
	#loading = false;

	constructor(
		site: ReadSite,
		target: NamedTarget,
		read: ReadKey,
		first: number,
		owner: WindowOwner,
		context: Context,
	) {
		this.target = target;
		this.read = read;
		// Closed by its list, or under it when its provider retires: either way its loads end.
		const queryOwner = { rebound: () => owner.rebound(), closed: () => this.#cancel.abort() };
		this.#query = new OpenQuery(site, target.spec, "rows", queryOwner, context);
		this.#first = first;
		this.#owner = owner;
		this.#loads = withAbortSignal(this.#cancel.signal, context);
	}

	/** Its end, where the list would open again: `undefined` while it shows the whole order. */
	get end(): Position | undefined {
		return this.#end;
	}

	/** Whether rows may follow what `rows` gives: it has an end. */
	get moreAfter(): boolean {
		return this.#end !== undefined;
	}

	/** Whether it has run. */
	get complete(): boolean {
		return this.#rows !== undefined;
	}

	/** Why its last run could not read it, until a run of it succeeds. */
	get failure(): { readonly error: unknown } | undefined {
		return this.#failure;
	}

	/** Whether its query was closed under it: its provider's attempt ended. */
	get retired(): boolean {
		return this.#query.closed;
	}

	/** How many `more` requests its good runs took, those it was opened with included. */
	get took(): number {
		return this.#read?.took ?? 0;
	}

	/** The context its rows are decoded under: its query's. */
	get context(): Context {
		return this.#query.context;
	}

	/** The loaded rows in order: its last run's own array. */
	rows(): readonly StoredRead[] {
		return this.#rows ?? NO_ROWS;
	}

	/** How its last good run's rows came from the rows before it (`undefined` before its first). */
	get change(): WindowChange | undefined {
		return this.#change;
	}

	/** Opens the window `from` a first page or a kept end, and resolves once its load settled. */
	async open(from: WindowFrom): Promise<void> {
		const sink = { adopt: (run: ReadRun): void => this.#adopt(run) };
		this.#read = this.#query.read({ kind: "window", first: this.#first, from }, sink);
		await this.#read.load(this.#loads);
	}

	/**
	 * Asks for `first` rows behind the end: the next run takes the request, a load now or a commit's run. Its list
	 * learns that it was taken from `took` once a run with it is adopted.
	 */
	more(): void {
		this.#read?.more();
		void this.#load();
	}

	/** Closes its query (no commit runs it again; its loads are aborted). */
	close(): void {
		this.#query.close();
	}

	/**
	 * Loads while a request is not taken (each load runs between commits, so only a registration that changed in
	 * between drops one, and a request asked during a load is taken by the next). It stops at a failed run (the next
	 * commit's run heals the window and takes the request), while a table it reads is held (its rebound successor
	 * takes the request) and once closed.
	 */
	async #load(): Promise<void> {
		const read = this.#read;
		if (this.#loading || read === undefined) return;
		this.#loading = true;
		try {
			while (read.asked && !read.held && !this.retired) {
				const run = await read.extend(this.#loads);
				if (run?.kind === "failed") return;
			}
		} finally {
			this.#loading = false;
		}
	}

	#adopt(run: ReadRun): void {
		// A window's read runs to window runs and failures (`store/window.ts`).
		const outcome = run as WindowOutcome;
		if (outcome.kind === "window") {
			this.#rows = outcome.rows;
			this.#change = outcome.change;
			this.#end = outcome.state.end;
			this.#failure = undefined;
		} else this.#failure = { error: outcome.error };
		this.#owner.adopted();
		// A request asked while this run read (a `more` asked of a window still opening): loaded after it.
		if (outcome.kind === "window" && this.#read?.asked === true) void this.#load();
	}
}

const NO_ROWS: readonly StoredRead[] = [];
