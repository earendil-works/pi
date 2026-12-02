// A list's window (decision "A list is its query's rows through one end", ERNDL-1177; D61, D70): the rows of a query's
// order from its start through one end position, or all of them while it has none, and its progress (the `more`
// requests asked and taken, where its last good run left it). Its first run reads a first page (a whole list's: every
// row, no end, ERNDL-1411); a later run the rows
// through the end (no limit: every row a commit brought into the range is in), and `first` rows behind it per `more`
// asked since. A commit follows its written rows instead of running: the query's own statement restricted to the rows
// each written row pairs with, applied to the rows the window has as splices (`window-rows.ts`). A read of this kind
// is registered as any other (`read.ts`); this class is its keeper.

import type { Context } from "../context/index.ts";
import type { SqliteExecutor, SqliteValue } from "../sqlite/index.ts";
import { type ChordMetrics, chordMetrics } from "../telemetry.ts";
import {
	type Keeper,
	type KeptFiling,
	type ReadExecutor,
	type ReadRun,
	type Refreshed,
	RUN,
	type RunAt,
	UNCHANGED,
} from "./read.ts";
import type { KeyView } from "./read-index.ts";
import {
	type Bounds,
	identity,
	identityOf,
	PAIRED_ROWS,
	type Position,
	type Range,
	type ReadPlan,
	type StoredRead,
	type Use,
} from "./read-plan.ts";
import type { Change } from "./skip.ts";
import type { Step } from "./step.ts";
import {
	GroupRows,
	identities,
	NO_ROWS,
	spliced,
	splicesOf,
	WindowRows,
	type WindowSplice,
	type WindowView,
} from "./window-rows.ts";

/**
 * Where a window stands after a run: its end (`undefined`: the whole order) and how many `more` requests the run had
 * taken (a run takes the ones asked since).
 */
export type WindowState = { readonly end: Position | undefined; readonly mores: number };

/**
 * Where a window opens: a first page, or from the end a list kept (`undefined`: it showed the whole order); either with
 * the `more` requests its list had asked of the same read and no window took yet (`asked`: its first run takes them).
 */
export type WindowFrom =
	| { readonly kind: "first"; readonly asked: number }
	| { readonly kind: "end"; readonly end: Position | undefined; readonly asked: number };

/**
 * How a list loads its rows: pages of `first` rows (a first page, then one per `more`), or the whole list at once (no
 * end ever, so no `more`).
 */
export type WindowPages = { readonly kind: "pages"; readonly first: number } | { readonly kind: "whole" };

/** A window's read: its pages; its first run reads a first page, or through the end it opens `from`. */
export type WindowKind = { readonly kind: "window"; readonly pages: WindowPages; readonly from: WindowFrom };

/**
 * How a window run's rows came from the rows before it: read whole (`held`: them by key and pair; `ids`: their keys'
 * identities for a key of several columns, `identities`), or the rows the run started from (`base`) changed by
 * `splices`.
 */
export type WindowChange =
	| { readonly kind: "whole"; readonly held: WindowRows; readonly ids: readonly unknown[] | undefined }
	| { readonly kind: "spliced"; readonly base: readonly StoredRead[]; readonly splices: readonly WindowSplice[] };

/** A window's run as its read hands it on: its rows in order, where it stands, and how it changed the rows. */
export type WindowRun = {
	readonly kind: "window";
	readonly rows: readonly StoredRead[];
	readonly state: WindowState;
	readonly change: WindowChange;
};

/** What a window's read runs to: a window run, or the failure of one. */
export type WindowOutcome = WindowRun | { readonly kind: "failed"; readonly error: unknown };

/**
 * What a step's follow of the window gives: its rows changed by splices, nothing changed, or that it must run (a
 * change it cannot follow, no rows to follow from, more asked than taken).
 */
type Followed =
	| {
			readonly kind: "spliced";
			readonly base: readonly StoredRead[];
			readonly state: WindowState;
			readonly splices: readonly WindowSplice[];
	  }
	| typeof UNCHANGED
	| typeof RUN;

/**
 * A step's run not adopted yet, with the backend transaction it ran in (another transaction's is a rolled-back
 * group's), where its group's last good run in that transaction left the window (a later step's failure moves
 * nothing), and the window as the group's later steps read it (`undefined` after a failed run: they run it).
 */
type Tentative = {
	readonly transaction: SqliteExecutor;
	readonly run: WindowOutcome;
	readonly stood: WindowState | undefined;
	readonly view: WindowRows | GroupRows | undefined;
};

/**
 * A list's window as its read keeps it: its `more` requests, where its last good adopted run left it, its adopted
 * rows (by order, key and pair), and a commit group's run not adopted yet. A new registration of the read (a binding
 * changed) takes its predecessor's requests and place: a `more` asked before is not lost, a failed run after it heals
 * at its end.
 */
export class Window implements Keeper {
	readonly kind = "window";
	readonly #plan: ReadPlan;
	readonly #what: WindowKind;
	readonly #filing: KeptFiling;
	/** Its `more` requests so far: a run takes the ones the run before it had not. */
	#mores: number;
	/** Where its last good adopted run left it: a failed run moves no end and takes no `more`. */
	#stood: WindowState | undefined;
	/**
	 * The first request a load queued in the commit queue takes, while one is queued (`OpenRead`): a commit's step takes
	 * only the requests before it, the queued load's are read at their place among the writes (design §11).
	 */
	#queuedFrom: number | undefined;
	/** Its adopted rows, standing at `#stood`; `undefined` before its first run and after a failed one. */
	#rows: WindowRows | undefined;
	#tentative: Tentative | undefined;

	constructor(plan: ReadPlan, what: WindowKind, filing: KeptFiling, previous?: Window) {
		this.#plan = plan;
		this.#what = what;
		this.#filing = filing;
		this.#mores = previous === undefined ? what.from.asked : previous.#mores;
		this.#stood = previous === undefined ? undefined : previous.#stood;
		this.#queuedFrom = previous === undefined ? undefined : previous.#queuedFrom;
	}

	/** It takes `first` rows more behind its end at its next run (a load, or a commit's: it runs then). */
	more(): void {
		this.#mores++;
	}

	/** How many `more` requests it was asked, those its list had asked of the same read before it included. */
	get requested(): number {
		return this.#mores;
	}

	/**
	 * Whether it was asked for more than its last good adopted run took. A window without an end has nothing behind
	 * it: whatever it is asked is taken (no load, no run for it).
	 */
	get asked(): boolean {
		return this.askedUpTo(this.#mores);
	}

	/** The first request a queued load takes (`undefined`: none is queued); a commit's step takes the ones before it. */
	loadQueuedFrom(from: number | undefined): void {
		this.#queuedFrom = from;
	}

	/** Whether its requests up to the `upTo`-th ask for more than its last good adopted run took (a load's, `RunAt`). */
	askedUpTo(upTo: number): boolean {
		const stood = this.#stood;
		return stood !== undefined && stood.end !== undefined && stood.mores < upTo;
	}

	/** How many `more` requests its good adopted runs took: all of them while it has no end. */
	get took(): number {
		const stood = this.#stood;
		if (stood === undefined) return 0;
		return stood.end === undefined ? this.#mores : stood.mores;
	}

	/**
	 * The keys the commit index files it by: its adopted rows' and those of a group's run not adopted yet (a whole
	 * run's rows, the keys the group changed); `undefined` while it has no adopted rows or the group's run failed: no
	 * write can be ruled out.
	 */
	kept(): readonly KeyView[] | undefined {
		const rows = this.#rows;
		const tentative = this.#tentative;
		if (rows === undefined) return undefined;
		if (tentative === undefined) return [rows.byKey];
		const { view } = tentative;
		if (view === undefined) return undefined;
		// A whole run's rows are its own (a tentative's rows are never the adopted ones).
		if (view.kind === "rows") return [rows.byKey, view.byKey];
		return view.base === rows ? [rows.byKey, view.changed] : [rows.byKey, view.base.byKey, view.changed];
	}

	/**
	 * One run on `reader`. A load (in the commit queue, between commits) reads only the rows behind the adopted end for
	 * the requests it takes (up to its `upTo`), appended as one splice; any other run reads whole, from where `#before`
	 * says: a load of a window without rows takes its requests up to `upTo`, a commit's run those no queued load takes, a
	 * first load all of them.
	 */
	async fetch(reader: ReadExecutor, metrics: ChordMetrics, at: RunAt): Promise<WindowRun> {
		const plan = this.#plan;
		const { pages } = this.#what;
		const adopted = this.#rows;
		if (at.kind === "load" && adopted !== undefined && this.askedUpTo(at.upTo)) {
			const base = adopted.rows;
			const { behind, state } = await loadBehind(plan, pages, this.#stood!, at.upTo, reader, metrics);
			const ids = identities(plan, behind);
			const splices =
				behind.length === 0 ? NO_SPLICES : [{ at: base.length, removed: NO_ROWS, inserted: behind, ids }];
			const rows = spliced(base, splices, () => behind);
			return { kind: "window", rows, state, change: { kind: "spliced", base, splices } };
		}
		const before = this.#before(at.kind === "step" ? at.transaction : undefined);
		const { rows, state } = await runWindow(plan, pages, before, this.#takes(at, before), reader, metrics);
		const ids = identities(plan, rows);
		return { kind: "window", rows, state, change: { kind: "whole", held: new WindowRows(plan, rows, ids), ids } };
	}

	/**
	 * Its run after a step's `changes`, from the window as the step finds it (its group's run in the step's transaction,
	 * else its adopted rows): the written rows read again by key, as splices; unchanged when no change can have changed
	 * it; to run when it must run. Never throws.
	 */
	async refresh(changes: readonly Change[], step: Step, context: Context): Promise<Refreshed> {
		this.#dropStale(step.executor);
		const tentative = this.#tentative;
		const view = tentative === undefined ? this.#rows : tentative.view;
		const state = tentative === undefined ? this.#stood : tentative.stood;
		// Asked for more than it took, and no queued load takes those requests: it runs (a window without an end has
		// nothing behind it to load).
		if (view === undefined || state === undefined || (state.end !== undefined && state.mores < this.#stepTakes()))
			return RUN;
		let followed: Followed;
		try {
			followed = await followWindow(this.#plan, changes, view, state, step, chordMetrics(context.telemetry.metrics));
		} catch (error) {
			return { kind: "failed", error };
		}
		if (followed.kind !== "spliced") return followed;
		const { base, splices } = followed;
		const rows = spliced(base, splices, (at) => splices[at]!.inserted);
		return { kind: "window", rows, state: followed.state, change: { kind: "spliced", base, splices } };
	}

	/** How many requests a whole run at `at` takes, starting from `before`. */
	#takes(at: RunAt, before: WindowState | undefined): number {
		switch (at.kind) {
			case "load":
				return at.upTo;
			case "step":
				// The requests no queued load takes, never fewer than the run it starts from took.
				return Math.max(this.#stepTakes(), before?.mores ?? 0);
			case "between":
				return this.#mores;
		}
	}

	/** The requests a commit's step may take: those before the first a queued load takes, else all of them. */
	#stepTakes(): number {
		return this.#queuedFrom === undefined ? this.#mores : this.#queuedFrom - 1;
	}

	/** A step's `run`, kept for the later steps of its group (in `transaction`) until it is adopted. */
	ran(transaction: SqliteExecutor, done: ReadRun): void {
		const run = outcomeOf(done);
		this.#dropStale(transaction);
		const before = this.#tentative;
		if (run.kind === "failed") {
			this.#tentative = { transaction, run, stood: before?.stood, view: undefined };
			this.#filing.refile();
			return;
		}
		const { change } = run;
		if (change.kind === "whole") {
			this.#tentative = { transaction, run, stood: run.state, view: change.held };
			this.#filing.refile();
			return;
		}
		// Spliced on the view the step followed: the group's, else the adopted rows.
		const followed = before?.view ?? this.#rows!;
		const group = followed.kind === "group" ? followed : new GroupRows(this.#plan, followed);
		const entered = group.apply(run.rows, change.splices);
		this.#tentative = { transaction, run, stood: run.state, view: group };
		if (group === followed) this.#filing.keysEntered(entered);
		else this.#filing.refile();
	}

	/**
	 * The step that ran `run` rolled back or was refused: its run goes (its rows and the keys the index filed by it),
	 * unless a later step's run replaced it already.
	 */
	discard(run: ReadRun): void {
		if (this.#tentative?.run !== run) return;
		this.#tentative = undefined;
		this.#filing.refile();
	}

	/**
	 * Adopts `run`: whole rows replace its rows, splices change them by key (the run started from them: commits and
	 * loads adopt in the order they ran). A failed run leaves it without rows (never skipped: the next commit runs it)
	 * and where it stood.
	 */
	adopt(done: ReadRun): void {
		const run = outcomeOf(done);
		if (this.#tentative?.run === run) this.#tentative = undefined;
		if (run.kind === "failed") {
			this.#rows = undefined;
			this.#filing.refile();
			return;
		}
		this.#stood = run.state;
		const { change } = run;
		if (change.kind === "whole") {
			this.#rows = change.held;
			this.#filing.refile();
			return;
		}
		// The adopted map changes in place: the keys it lost are told, as no view the index walks would show them gone (a
		// later step of the group that ran whole replaced the group's view of the keys it touched).
		const { entered, left } = this.#rows!.apply(run.rows, change.splices);
		this.#filing.refile();
		this.#filing.keysEntered(entered);
		this.#filing.keysLeft(left);
	}

	/** A group's run of another backend transaction is a rolled-back group's: it goes, and the keys filed by it. */
	#dropStale(transaction: SqliteExecutor): void {
		if (this.#tentative === undefined || this.#tentative.transaction === transaction) return;
		this.#tentative = undefined;
		this.#filing.refile();
	}

	/**
	 * Where a run starts from: where its group's last good run in `transaction` left it (a failed step after it moved
	 * nothing), else where its last good adopted run did, else the end a list kept (`from`); `undefined`: a first page.
	 */
	#before(transaction: SqliteExecutor | undefined): WindowState | undefined {
		const tentative = this.#tentative;
		const group = tentative !== undefined && tentative.transaction === transaction ? tentative.stood : undefined;
		if (group !== undefined) return group;
		if (this.#stood !== undefined) return this.#stood;
		const { from } = this.#what;
		// Started from a kept end: its first run takes the requests its list had asked (`from.asked`) and the later ones.
		return from.kind === "first" ? undefined : { end: from.end, mores: 0 };
	}
}

/**
 * `run` as a window's: a window's read runs to window runs and failures only (`fetch`, `refresh`); its keeper and its
 * sink take its runs through this one cast.
 */
export function outcomeOf(run: ReadRun): WindowOutcome {
	return run as WindowOutcome;
}

/** No splice: the shared empty list. */
const NO_SPLICES: readonly WindowSplice[] = [];

/** All rows: SQLite's `LIMIT -1`. */
const ALL = -1;

/**
 * One whole run of a window on `reader`: a first page (`before` undefined) and `first` rows more per `more` asked of
 * it, else the rows through `before`'s end and `first` rows behind it per `more` asked since (`mores`); one row more as
 * the witness that the order goes on. A whole list's first page is every row, with no end.
 */
async function runWindow(
	plan: ReadPlan,
	pages: WindowPages,
	before: WindowState | undefined,
	mores: number,
	reader: ReadExecutor,
	metrics: ChordMetrics,
): Promise<{ readonly rows: readonly StoredRead[]; readonly state: WindowState }> {
	if (before === undefined) {
		if (pages.kind === "whole") {
			return { rows: await select(plan, { limit: ALL }, reader, metrics), state: { end: undefined, mores } };
		}
		// A first page, and the pages asked of it before it ran (a `more` asked of a window still opening).
		const count = (mores + 1) * pages.first;
		const rows = await select(plan, { limit: count + 1 }, reader, metrics);
		if (rows.length <= count) return { rows, state: { end: undefined, mores } };
		rows.length = count;
		return { rows, state: { end: positionOf(plan, rows.at(-1)!), mores } };
	}
	const range = before.end === undefined ? { limit: ALL } : { through: before.end, limit: ALL };
	const rows = await select(plan, range, reader, metrics);
	const { behind, state } = await loadBehind(plan, pages, before, mores, reader, metrics);
	return { rows: behind.length === 0 ? rows : rows.concat(behind), state };
}

/**
 * The rows behind the end of a window standing at `state`, `first` per `more` asked since (`mores`), and where it
 * stands with them: only the rows behind are read (a load beside no commit, or a run that read through the end). A
 * whole list has no end, so nothing behind it.
 */
async function loadBehind(
	plan: ReadPlan,
	pages: WindowPages,
	state: WindowState,
	mores: number,
	reader: ReadExecutor,
	metrics: ChordMetrics,
): Promise<{ readonly behind: readonly StoredRead[]; readonly state: WindowState }> {
	if (mores === state.mores || state.end === undefined || pages.kind === "whole") {
		return { behind: NO_ROWS, state: { end: state.end, mores } };
	}
	const asked = (mores - state.mores) * pages.first;
	const behind = await select(plan, { after: state.end, limit: asked + 1 }, reader, metrics);
	if (behind.length <= asked) return { behind, state: { end: undefined, mores } };
	behind.length = asked;
	return { behind, state: { end: positionOf(plan, behind.at(-1)!), mores } };
}

/** The rows of `range` of the plan's statement, counted. */
async function select(
	plan: ReadPlan,
	range: Range,
	reader: ReadExecutor,
	metrics: ChordMetrics,
): Promise<StoredRead[]> {
	const { sql, params } = plan.select(range);
	const stored = await reader.all<StoredRead>(sql, ...params);
	metrics.counter("chord.query.rows").add(stored.length);
	return stored;
}

/** The position of `row` in the plan's order. */
function positionOf(plan: ReadPlan, row: StoredRead): Position {
	return plan.order.columns.map((name) => row[name]!);
}

/**
 * How many rows one written row may pair with (`PAIRED_ROWS` reads one more), and how many written rows one step asks
 * about at least: past either the window runs (no caps: where following stops paying). A long window asks about more
 * (an eighth of its rows): a keyed statement costs what a few rows of a run do (measured: `benchmarks.md`, "The follow's
 * two thresholds"), and a run reads, decodes and diffs every row it has.
 */
const FOLLOWED = PAIRED_ROWS - 1;
const FOLLOWED_PER_STEP = 8;

/**
 * The splices a step's `changes` make of the window as `view` has it, standing at `state`: the rows each written row
 * pairs with now, read by key through its end, enter; the rows the written ones paired with, and the rows of the keys
 * read again, leave. No row nobody wrote is read or visited. Unchanged: no change can have changed it; to run: a
 * change names no row (a bulk write), pairs with unknown rows, or is one of too many: the window runs instead.
 */
async function followWindow(
	plan: ReadPlan,
	changes: readonly Change[],
	view: WindowView,
	state: WindowState,
	step: ReadExecutor,
	metrics: ChordMetrics,
): Promise<Followed> {
	const { end } = state;
	const bounds: Bounds = end === undefined ? {} : { through: end };
	const written = writtenRows(plan, changes);
	if (written === undefined) return RUN;
	const key = plan.query.table.key;
	const most = Math.max(FOLLOWED_PER_STEP, view.rows.length >> 3);
	// What leaves and what enters, by key.
	const leaving = new Map<unknown, StoredRead>();
	const entering = new Map<unknown, StoredRead>();
	let asked = 0;
	for (const { use, values, id, change } of written.values()) {
		const held = use.role === "own" ? view.row(id) !== undefined : !isEmpty(view.paired(use, id));
		const leaves = change.kind === "delete" || (change.kind === "update" && !assigns(change.assigned, use.enters));
		// Not among its rows, and it cannot enter them by leaving or by a change of no deciding column.
		if (!held && use.role !== "exists" && leaves) continue;
		// An own or a joined row that was deleted pairs with no row any more.
		if (use.role === "exists" || change.kind !== "delete") {
			if (!use.keyed || asked++ === most) return RUN;
			metrics.counter("chord.query.probes").add(1);
			// Checked by `writtenRows`: it names a row and pairs with own rows.
			const { sql, params } = plan.paired(bounds, use.pairs!, values);
			const read = await step.all<StoredRead>(sql, ...params);
			metrics.counter("chord.query.rows").add(read.length);
			if (read.length > FOLLOWED) return RUN;
			for (const row of read) entering.set(identity(key, row), row);
		}
		if (!held) continue;
		if (use.role === "own") leaving.set(id, view.row(id)!);
		else for (const row of view.paired(use, id)) leaving.set(identity(key, row), row);
	}
	// A row read again replaces the row of its key the window holds.
	for (const id of entering.keys()) {
		const row = view.row(id);
		if (row !== undefined) leaving.set(id, row);
	}
	if (leaving.size === 0 && entering.size === 0) return UNCHANGED;
	return { kind: "spliced", base: view.rows, state, splices: splicesOf(plan, view.rows, leaving.values(), entering) };
}

/** A written row as a window follows it: the use of its table, what it pairs by, and its write. */
type Written = { readonly use: Use; readonly values: SqliteValue[]; readonly id: unknown; readonly change: Change };

/**
 * The rows `changes` wrote, by the use they are of and what they pair by: one written twice is asked about once, as a
 * put (what its writes left is what the database says). `undefined` when one names no row or pairs unstably.
 */
function writtenRows(plan: ReadPlan, changes: readonly Change[]): Map<string, Written> | undefined {
	const written = new Map<string, Written>();
	for (const change of changes) {
		for (let at = 0; at < plan.uses.length; at++) {
			const use = plan.uses[at]!;
			if (use.table !== change.table) continue;
			// An `update` that assigns none of the columns the window depends on in that table.
			if (change.kind !== "put" && change.kind !== "delete" && !assigns(change.assigned, use.depends)) continue;
			if (change.kind === "bulk" || !use.stable || use.pairs === undefined) return undefined;
			const values = use.pairedBy.map((name) => change.key[name]!);
			const id = identityOf(values);
			const key = `${at}:${typeof id}:${String(id)}`;
			const earlier = written.get(key);
			written.set(key, {
				use,
				values,
				id,
				change: earlier === undefined ? change : { ...change, kind: "put", assigned: undefined },
			});
		}
	}
	return written;
}

/** Whether `rows` yields none. */
function isEmpty(rows: Iterable<StoredRead>): boolean {
	for (const _ of rows) return false;
	return true;
}

/** Whether a write that assigned `assigned` (`undefined`: every column) may have assigned one of `columns`. */
function assigns(assigned: readonly string[] | undefined, columns: ReadonlySet<string>): boolean {
	if (assigned === undefined) return true;
	for (let at = 0; at < assigned.length; at++) if (columns.has(assigned[at]!)) return true;
	return false;
}
