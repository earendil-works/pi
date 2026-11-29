// Reads (slice 14 §3.2, §3.3): one statement the store keeps current. A read is registered with the store under
// every table it uses; a commit that writes one of them refreshes it in its step through its keeper: a range or a
// count is skip-tested and, unless it skips, run again (`ranged.ts`); a list's window follows the written rows
// (`window.ts`). What a read does with its rows is its sink's business (a live query's rows, a list's window, a count).

import type { Context } from "../context/index.ts";
import type { SqliteExecutor } from "../sqlite/index.ts";
import { type ChordMetrics, chordMetrics } from "../telemetry.ts";
import { Ranged, type ReadResult } from "./ranged.ts";
import type { KeyView } from "./read-index.ts";
import type { Range, ReadPlan } from "./read-plan.ts";
import type { Change } from "./skip.ts";
import type { Step } from "./step.ts";
import { Window, type WindowKind, type WindowRun } from "./window.ts";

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
