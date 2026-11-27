// A list's window on one target (decision "A list is its query's rows through one end", ERNDL-1177): the open query
// of the list's named query and arguments, and its one read, a window (`store/window.ts`): the rows from the start of
// the order through the list's end, or all of them while it has none. A run is the whole value: nothing is cut,
// merged or patched, and `more` moves the end `first` rows on.

import type { Context } from "../context/index.ts";
import { OpenQuery, type OpenRead, type ReadSite } from "../store/open-query.ts";
import type { ReadRun } from "../store/read.ts";
import type { Position, StoredRead } from "../store/read-plan.ts";
import type { LiveTarget } from "../store/shared-read.ts";

/** Who a window tells: its list. */
export type WindowOwner = {
	/** A run was adopted; called inside a batch. */
	adopted(): void;
	/** A binding of its query changed (rows and order may be others): its list reads the target again. */
	rebound(): void;
};

/** Where a window opens: a first page, or from the end a list kept (`undefined`: it showed the whole order). */
export type WindowFrom = { readonly kind: "first" } | { readonly kind: "end"; readonly end: Position | undefined };

/** The window of a list for one target (a query and its arguments). */
export class ListWindow {
	readonly target: LiveTarget;
	readonly #query: OpenQuery;
	readonly #first: number;
	readonly #owner: WindowOwner;
	#read: OpenRead | undefined;
	#rows: readonly StoredRead[] | undefined;
	#end: Position | undefined;
	#failure: { readonly error: unknown } | undefined;

	constructor(site: ReadSite, target: LiveTarget, first: number, owner: WindowOwner, context: Context) {
		this.target = target;
		this.#query = new OpenQuery(site, target.spec, "rows", owner, context);
		this.#first = first;
		this.#owner = owner;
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

	get context(): Context {
		return this.#query.context;
	}

	/** The loaded rows in order: its last run's own array. */
	rows(): readonly StoredRead[] {
		return this.#rows ?? NO_ROWS;
	}

	/** Opens the window `from` a first page or a kept end, and resolves once its load settled. */
	async open(from: WindowFrom): Promise<void> {
		const sink = { adopt: (run: ReadRun): void => this.#adopt(run) };
		const kept = from.kind === "end" ? { end: from.end } : undefined;
		this.#read = this.#query.read({ kind: "window", first: this.#first, from: kept }, sink);
		await this.#read.load(this.#query.context);
	}

	/** Loads `first` rows behind the end; without one there is nothing more to load. */
	async more(): Promise<void> {
		if (this.#end === undefined) return;
		this.#read?.more();
		await this.#read?.load(this.#query.context);
	}

	/** Closes its query: no commit runs it again. */
	close(): void {
		this.#query.close();
	}

	#adopt(run: ReadRun): void {
		if (run.kind === "rows") {
			this.#rows = run.result.rows;
			// A window's run says where it ends.
			this.#end = run.result.kept.window?.end;
			this.#failure = undefined;
		} else {
			// A window's run is rows or a failure: a count is another read's.
			this.#failure = { error: (run as Extract<ReadRun, { readonly kind: "failed" }>).error };
			this.#read?.forget();
		}
		this.#owner.adopted();
	}
}

const NO_ROWS: readonly StoredRead[] = [];
