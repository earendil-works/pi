// Reads (slice 14 §3.2, §3.3): one statement the store keeps current. A read is registered with the store under
// every table it uses; a commit that writes one of them refreshes it in its step through its keeper: a range or a
// count is skip-tested and, unless it skips, run again (`Ranged`); a list's window follows the written rows
// (`window.ts`). What a read does with its rows is its sink's business (a live query's rows, a list's window, a count).

import type { Context } from "../context/index.ts";
import type { SqliteExecutor } from "../sqlite/index.ts";
import { type ChordMetrics, chordMetrics } from "../telemetry.ts";
import type { KeyView } from "./read-index.ts";
import { identity, type Position, type Range, type ReadPlan, type StoredRead, type Use } from "./read-plan.ts";
import { type Change, skips } from "./skip.ts";
import type { Step } from "./step.ts";
import { Window, type WindowKind, type WindowRun } from "./window.ts";

/**
 * The rows of one run, at most the range's `limit`; `more` says a further row followed inside the range. The keys
 * are of every row fetched, the one past `limit` included (slice 14 §3.3).
 */
export type ReadResult = {
	readonly rows: readonly StoredRead[];
	readonly more: boolean;
	/** What a read keeps of the run once adopted. */
	readonly kept: KeptRows;
	/**
	 * The identity (`identity`) of each fetched row's key, in order, for a key of several columns: its JSON, made once
	 * per row for the read and for whoever decodes the rows (`DecodedRows`). `undefined` for a key of one column (the
	 * value itself: nothing to make).
	 */
	readonly ids: readonly unknown[] | undefined;
};

/**
 * What a read keeps of a run of rows for the skip test: not the rows (node:sqlite returns each as a dictionary-mode
 * object, 256 B for two columns; the read's owner keeps what it shows), only the keys, pairs and bound.
 */
export type KeptRows = {
	readonly kind: "rows";
	/** The own keys of the fetched rows, each as `identityOf` its key values. */
	readonly keys: ReadonlySet<unknown>;
	/** Per use of another table, the fetched rows' values of the own columns it pairs by, each as `identityOf` them. */
	readonly paired: ReadonlyMap<Use, ReadonlySet<unknown>>;
	/** The position of the row past `limit`, when there is one: the read's range ends there. */
	readonly past: Position | undefined;
};

/** What a read keeps of an adopted run: its rows' keys, or that it counted. */
export type Kept = KeptRows | { readonly kind: "count" };

/** What a count keeps: nothing but that it has a result. */
const COUNTED: Kept = { kind: "count" };

/** One run of a read: its result, the number of a count, a list window's rows (`window.ts`), or why it could not run. */
export type ReadRun =
	| { readonly kind: "rows"; readonly result: ReadResult }
	| { readonly kind: "count"; readonly count: number }
	| WindowRun
	| { readonly kind: "failed"; readonly error: unknown };

/** What a read runs its statements on: a commit step, or the backend under the store's guarded read. */
export type ReadExecutor = Pick<SqliteExecutor, "all" | "get">;

/** Who takes a read's runs: called inside the batch of the commit that ran it. */
export type ReadSink = { adopt(run: ReadRun): void };

/**
 * Who takes a registered read's runs: its open read, told which read ran (a run of an earlier registration is
 * dropped by it). One object for all its registrations, not a closure per registration (136 B).
 */
export type RunSink = { adopt(run: ReadRun, read: Read): void };

/** Who is told when the keys a read keeps change: the commit index it is filed in (slice 15 §3). */
export type KeptKeysWatcher = {
	/** The key views `read.kept()` gives changed (other objects, or none). */
	kept(read: Read): void;
	/** Keys entered a view `read.kept()` gives (a list's window, changed by key). */
	keysEntered(read: Read, keys: readonly unknown[]): void;
	/** Keys left a view `read.kept()` gives: unfiled unless another of its views has them. */
	keysLeft(read: Read, keys: readonly unknown[]): void;
};

/** What a read is: the rows of a range, the number of rows of its condition, or a list's window (`window.ts`). */
export type ReadKind = { readonly kind: "rows"; readonly range: Range } | { readonly kind: "count" } | WindowKind;

/**
 * What a read keeps of its runs and how it runs, behind its registration: a range's or a count's last runs for the skip
 * test (`Ranged`), or a list's window (`Window`). A read forwards to it.
 */
export interface Keeper {
	/** Which it is. */
	readonly kind: "ranged" | "window";
	/** The keys the commit index files the read by; `undefined`: no write can be ruled out. */
	kept(): readonly KeyView[] | undefined;
	/** One run on `reader`, counted, where `at` says. A backend error throws. */
	fetch(reader: ReadExecutor, metrics: ChordMetrics, at: RunAt): Promise<ReadRun>;
	/** What a commit step's `changes` make of it: its new run, nothing, or that its read must run. Never throws. */
	refresh(changes: readonly Change[], step: Step, context: Context): Promise<Refreshed>;
	/** A step's run, kept for the later steps of its group (in `transaction`) until it is adopted. */
	ran(transaction: SqliteExecutor, run: ReadRun): void;
	/** The step that ran `run` rolled back or was refused: its run goes, unless a later step's replaced it. */
	discard(run: ReadRun): void;
	/** Takes `run` as its state. */
	adopt(run: ReadRun): void;
}

/**
 * Where a run reads: between commits (a first load, outside the commit queue), in a window's load in the commit queue
 * (`upTo`: it takes the `more` requests asked of its window up to that count, design §11), or in a commit step's backend
 * transaction (a window starts from its group's run in it).
 */
export type RunAt =
	| { readonly kind: "between" }
	| { readonly kind: "load"; readonly upTo: number }
	| { readonly kind: "step"; readonly transaction: SqliteExecutor };

/** A run between commits, outside the queue. */
export const BETWEEN: RunAt = { kind: "between" };

/**
 * What a keeper's refresh gives: a run (a window's follow: its rows changed by splices, or its failure), `unchanged`
 * (the changes cannot have changed it), or `run` (its read runs in the step).
 */
export type Refreshed = ReadRun | { readonly kind: "unchanged" } | { readonly kind: "run" };

/** Who a keeper tells when the keys it keeps change: its read, which tells the commit index. */
export type KeptFiling = {
	/** The key views (`Keeper.kept`) changed: filed again by them. */
	refile(): void;
	/** Keys entered a view it keeps: filed now. */
	keysEntered(keys: readonly unknown[]): void;
	/** Keys left its adopted view: unfiled unless another view it keeps (a group's not adopted yet) still has them. */
	keysLeft(keys: readonly unknown[]): void;
};

/**
 * A read registered with the store: its plan, what it reads, who takes its runs, and its keeper, which keeps what the
 * skip test needs (a range, a count) or a list's rows and progress (a window, which follows a commit's written rows).
 */
export class Read implements KeptFiling {
	readonly plan: ReadPlan;
	readonly what: ReadKind;
	readonly sink: RunSink;
	/** Which registration of its open read it is. */
	readonly registration: number;
	readonly keeper: Ranged | Window;
	/** The commit index that files it by its kept keys, if one does. */
	#watcher: KeptKeysWatcher | undefined;

	/**
	 * A read of `plan`; `previous`, the registration it replaces (a binding changed), hands a window on what it was
	 * asked and where it stood: a `more` asked before is not lost, a failed run after it heals at its end.
	 */
	constructor(plan: ReadPlan, what: ReadKind, sink: RunSink, registration: number, previous?: Read) {
		this.plan = plan;
		this.what = what;
		this.sink = sink;
		this.registration = registration;
		this.keeper =
			what.kind === "window" ? new Window(plan, what, this, previous?.window) : new Ranged(plan, what, this);
	}

	/** Its window, for a list's window's read (its requests and loads, `open-query.ts`). */
	get window(): Window | undefined {
		return this.keeper.kind === "window" ? this.keeper : undefined;
	}

	/** Tells `watcher` from now on whenever `kept` changes. */
	watchKept(watcher: KeptKeysWatcher | undefined): void {
		this.#watcher = watcher;
	}

	/** Its keeper's key views changed: the commit index files it again by them. */
	refile(): void {
		this.#watcher?.kept(this);
	}

	/** Keys entered its keeper's views. */
	keysEntered(keys: readonly unknown[]): void {
		this.#watcher?.keysEntered(this, keys);
	}

	/** Keys left its keeper's adopted view. */
	keysLeft(keys: readonly unknown[]): void {
		this.#watcher?.keysLeft(this, keys);
	}

	/** The keys the commit index files it by (`Keeper.kept`). */
	kept(): readonly KeyView[] | undefined {
		return this.keeper.kept();
	}

	/** Runs the read inside a commit step, after its writes: the run, or the failure; it never throws. */
	async run(step: Step, context: Context): Promise<ReadRun> {
		try {
			return await this.fetch(step, context, { kind: "step", transaction: step.executor });
		} catch (error) {
			return { kind: "failed", error };
		}
	}

	/**
	 * One run on `reader`, counted where it happens, where `at` says (between commits unless said); a backend error
	 * throws (the store's guarded read takes it).
	 */
	fetch(reader: ReadExecutor, context: Context, at: RunAt = BETWEEN): Promise<ReadRun> {
		const metrics = chordMetrics(context.telemetry.metrics);
		metrics.counter("chord.query.runs").add(1);
		return this.keeper.fetch(reader, metrics, at);
	}

	/** Its run after a commit step's `changes`: skip-tested, or a window's follow; `undefined` when unchanged. */
	async refresh(changes: readonly Change[], step: Step, context: Context): Promise<ReadRun | undefined> {
		const refreshed = await this.keeper.refresh(changes, step, context);
		if (refreshed.kind === "unchanged") return undefined;
		return refreshed.kind === "run" ? this.run(step, context) : refreshed;
	}

	/** A step's run, kept for the later steps of its group until it is adopted. */
	ran(transaction: SqliteExecutor, run: ReadRun): void {
		this.keeper.ran(transaction, run);
	}

	/**
	 * The step that ran `run` rolled back or was refused: its run goes (its rows and the keys the index filed by it),
	 * unless a later step's run replaced it already.
	 */
	discard(run: ReadRun): void {
		this.keeper.discard(run);
	}

	/** Takes `run` as its state and hands it to the sink. */
	adopt(run: ReadRun): void {
		this.keeper.adopt(run);
		this.sink.adopt(run, this);
	}
}

/** A range's or a count's refresh: the changes leave its result as it is, or it runs. */
const UNCHANGED: Refreshed = { kind: "unchanged" };
const RUN: Refreshed = { kind: "run" };

/**
 * What a range's or a count's read keeps for the skip test: what it kept of its last adopted run, and of a run a commit
 * group has not adopted yet (`tentative`: a later step of the group tests against it).
 */
export class Ranged implements Keeper {
	readonly kind = "ranged";
	readonly plan: ReadPlan;
	readonly #what: Exclude<ReadKind, WindowKind>;
	readonly #filing: KeptFiling;
	/** What it keeps of its last adopted run; `undefined` while loading or failed: such a read is never skipped. */
	#adopted: Kept | undefined;
	/** A step's run not adopted yet, with the backend transaction it ran in (a rolled-back group's is stale). */
	#tentative: { readonly transaction: SqliteExecutor; readonly run: ReadRun } | undefined;

	constructor(plan: ReadPlan, what: Exclude<ReadKind, WindowKind>, filing: KeptFiling) {
		this.plan = plan;
		this.#what = what;
		this.#filing = filing;
	}

	/**
	 * The keys of the rows a skip test of this read may compare against: its adopted run's, and a group's run not
	 * adopted yet; `undefined` while some such run is no rows (loading, failed, a count): then no write can be ruled out.
	 */
	kept(): readonly KeyView[] | undefined {
		const adopted = this.#adopted;
		const tentative = this.#tentative?.run;
		if (adopted?.kind !== "rows" || (tentative !== undefined && tentative.kind !== "rows")) return undefined;
		return tentative === undefined ? [adopted.keys] : [adopted.keys, tentative.result.kept.keys];
	}

	/**
	 * What the skip test of a step in `transaction` compares against: the group's latest run, else the adopted one;
	 * `undefined` while loading or failed.
	 */
	latest(transaction: SqliteExecutor): Kept | undefined {
		const tentative = this.#tentative;
		if (tentative?.transaction !== transaction) return this.#adopted;
		return keptOf(tentative.run);
	}

	/** The range its probe asks about: the read's own, ending at the row past its limit when there is one. */
	probed(kept: KeptRows): Range {
		// A count keeps no rows: only a range's are probed (slice 14 §3.3).
		const { range } = this.#what as Extract<ReadKind, { readonly kind: "rows" }>;
		return kept.past === undefined ? { ...range, limit: 1 } : { ...range, through: kept.past, limit: 1 };
	}

	async fetch(reader: ReadExecutor, metrics: ChordMetrics): Promise<ReadRun> {
		const what = this.#what;
		if (what.kind === "count") {
			const { sql, params } = this.plan.count();
			const row = await reader.get<{ readonly count: number }>(sql, ...params);
			return { kind: "count", count: row?.count ?? 0 };
		}
		// One row more than asked for: whether a further row exists, and where the range ends.
		const { sql, params } = this.plan.select({ ...what.range, limit: what.range.limit + 1 });
		const stored = await reader.all<StoredRead>(sql, ...params);
		metrics.counter("chord.query.rows").add(stored.length);
		return { kind: "rows", result: this.#result(stored, what.range) };
	}

	/** Skip-tested (`skip.ts`): unchanged when the changes leave its result as it is, else it runs. */
	async refresh(changes: readonly Change[], step: Step, context: Context): Promise<Refreshed> {
		return (await skips(this, changes, step, context)) ? UNCHANGED : RUN;
	}

	ran(transaction: SqliteExecutor, run: ReadRun): void {
		this.#tentative = { transaction, run };
		this.#filing.refile();
	}

	discard(run: ReadRun): void {
		if (this.#tentative?.run !== run) return;
		this.#tentative = undefined;
		this.#filing.refile();
	}

	adopt(run: ReadRun): void {
		if (this.#tentative?.run === run) this.#tentative = undefined;
		this.#adopted = keptOf(run);
		this.#filing.refile();
	}

	#result(stored: readonly StoredRead[], range: Range): ReadResult {
		const { plan } = this;
		const keyColumns = plan.query.table.key;
		const keys = new Set<unknown>();
		const ids = keyColumns.length === 1 ? undefined : new Array<unknown>(stored.length);
		// Made by the first use that pairs: a read of its own table alone (most reads) shares the empty map.
		let paired: Map<Use, Set<unknown>> | undefined;
		for (const use of plan.uses) {
			if (use.role === "own" || use.pairs === undefined) continue;
			paired ??= new Map();
			paired.set(use, new Set());
		}
		for (let at = 0; at < stored.length; at++) {
			const row = stored[at]!;
			const id = identity(keyColumns, row);
			keys.add(id);
			if (ids !== undefined) ids[at] = id;
			if (paired !== undefined) for (const [use, values] of paired) values.add(identity(use.pairs!, row));
		}
		const more = stored.length > range.limit;
		const past = more ? plan.order.columns.map((name) => stored[range.limit]![name]!) : undefined;
		const kept: KeptRows = { kind: "rows", keys, paired: paired ?? NOTHING_PAIRED, past };
		return { rows: more ? stored.slice(0, range.limit) : stored, more, kept, ids };
	}
}

/** What a read keeps of `run`: `undefined` for a failed one. */
function keptOf(run: ReadRun): Kept | undefined {
	return run.kind === "rows" ? run.result.kept : run.kind === "count" ? COUNTED : undefined;
}

/** No use pairs with another table: the shared empty map. */
const NOTHING_PAIRED: ReadonlyMap<Use, ReadonlySet<unknown>> = new Map();
