// A list's window on one target (decision "A list is its query's rows through one end", ERNDL-1177): the open query
// of the list's named query and arguments, and its one read, a window (`store/window.ts`): the rows from the start of
// the order through the list's end, or all of them while it has none. A run is the window's rows after a commit or a
// load: read whole, or the rows before it changed by splices (`store/window-rows.ts`); `more` moves the end `first`
// rows on.

import { type Context, withAbortSignal } from "../context/index.ts";
import { handedOut } from "../state/internal.ts";
import { OpenQuery, type OpenRead, type ReadSite } from "../store/open-query.ts";
import type { ReadRun } from "../store/read.ts";
import { identity, type Position, type StoredRead } from "../store/read-plan.ts";
import { outcomeOf, type WindowChange, type WindowFrom, type WindowPages } from "../store/window.ts";
import { NO_ROWS, type WindowSplice } from "../store/window-rows.ts";
import type { SpliceKeys } from "./list-ops.ts";
import type { QueryRead } from "./list-requests.ts";
import type { NamedTarget } from "./named-query.ts";

/** Who a window tells: its list. */
export type WindowOwner = {
	/**
	 * A run was adopted, inside a batch: how its rows came from the rows before (`undefined`: it failed). Handed on, not
	 * kept: a spliced change holds the rows before it.
	 */
	adopted(change: WindowChange | undefined): void;
	/** A binding of its query changed (rows and order may be others): its list reads the target again. */
	rebound(): void;
};

/** The window of a list for one target (a query and its arguments). */
export class ListWindow {
	readonly target: NamedTarget;
	/** What it reads: the named query (by its list's reader's path), table, order and arguments. */
	readonly read: QueryRead;
	/** How its splices tell their rows apart: by its table's key. */
	readonly keys: SpliceKeys<WindowSplice>;
	readonly #query: OpenQuery;
	readonly #pages: WindowPages;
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
	#end: Position | undefined;
	#failure: { readonly error: unknown } | undefined;

	constructor(
		site: ReadSite,
		target: NamedTarget,
		read: QueryRead,
		pages: WindowPages,
		owner: WindowOwner,
		context: Context,
	) {
		this.target = target;
		this.read = read;
		this.keys = new StoredKeys(target.spec.query.table.key);
		// Closed by its list, or under it when its provider retires: either way its loads end.
		const queryOwner = { rebound: () => owner.rebound(), closed: () => this.#cancel.abort() };
		this.#query = new OpenQuery(site, target.spec, "rows", queryOwner, context);
		this.#pages = pages;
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

	/** Opens the window `from` a first page or a kept end, and resolves once its load settled. */
	async open(from: WindowFrom): Promise<void> {
		const sink = { adopt: (run: ReadRun): void => this.#adopt(run) };
		this.#read = this.#query.read({ kind: "window", pages: this.#pages, from }, sink);
		await this.#read.load(this.#loads);
	}

	/**
	 * Asks for `first` rows behind the end: a load in the commit queue at the point it is asked takes the request
	 * (`OpenRead.more`). Its list learns that it was taken from `took` once a run with it is adopted.
	 */
	more(): void {
		this.#read?.more(this.#loads);
	}

	/** Its list failed (its calls rejected): the loads queued for them take nothing until it heals (`OpenRead`). */
	suspendLoads(): void {
		this.#read?.suspendLoads();
	}

	/** Its list shows a good value again: the loads a failure suspended read at their place. */
	resumeLoads(): void {
		this.#read?.resumeLoads();
	}

	/** Closes its query (no commit runs it again; its loads are aborted). */
	close(): void {
		this.#query.close();
	}

	#adopt(run: ReadRun): void {
		const outcome = outcomeOf(run);
		if (outcome.kind === "window") {
			this.#rows = outcome.rows;
			this.#end = outcome.state.end;
			this.#failure = undefined;
		} else {
			// Kept until a run reads again: its stack made text.
			this.#failure = { error: handedOut(outcome.error) };
		}
		// A request asked while this run read (a `more` asked of a window still opening): loaded after it. Queued before
		// the list takes the run, so a failure of its rows suspends that load too (`suspendLoads`).
		if (outcome.kind === "window") this.#read?.loadAsked(this.#loads);
		this.#owner.adopted(outcome.kind === "window" ? outcome.change : undefined);
	}
}

/** How a window's splices tell their rows apart: by the stored rows' keys, a run's identities when it made them. */
class StoredKeys implements SpliceKeys<WindowSplice> {
	readonly #key: readonly string[];

	constructor(key: readonly string[]) {
		this.#key = key;
	}

	removed(splice: WindowSplice, at: number): unknown {
		return identity(this.#key, splice.removed[at]!);
	}

	inserted(splice: WindowSplice, at: number): unknown {
		const { ids } = splice;
		return ids === undefined ? identity(this.#key, splice.inserted[at]!) : ids[at];
	}

	/** A stored key's identity: the column itself for a key of one column, as the window's maps have it. */
	sameKey(splice: WindowSplice): boolean {
		return this.removed(splice, 0) === this.inserted(splice, 0);
	}
}
