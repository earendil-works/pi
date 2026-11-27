// Reads (slice 14 §3.2, §3.3): one statement the store keeps current. A read is registered with the store under
// every table it uses; a commit that writes one of them runs the skip test and, unless it skips, runs the read again
// in its step. What a read does with its rows is its sink's business (a live query's rows, a list's window, a count).

import type { Context } from "../context/index.ts";
import type { SqliteExecutor } from "../sqlite/index.ts";
import { chordMetrics } from "../telemetry.ts";
import { identity, type Position, type Range, type ReadPlan, type StoredRead, type Use } from "./read-plan.ts";
import type { Change } from "./skip.ts";
import type { Step } from "./step.ts";
import { followWindow, loadBehind, runWindow, type WindowKind, type WindowRun, type WindowState } from "./window.ts";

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
	/** A list's window: where it stands after the run (`window.ts`); `undefined` for a range. */
	readonly window?: WindowState;
};

/** What a read keeps of an adopted run: its rows' keys, or that it counted. */
export type Kept = KeptRows | { readonly kind: "count" };

/** What a count keeps: nothing but that it has a result. */
const COUNTED: Kept = { kind: "count" };

/** One run of a read: its result, the number of a count, or why it could not run. */
export type ReadRun =
	| { readonly kind: "rows"; readonly result: ReadResult }
	| { readonly kind: "count"; readonly count: number }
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
export type KeptKeysWatcher = { kept(read: Read): void };

/** What a read is: the rows of a range, the number of rows of its condition, or a list's window (`window.ts`). */
export type ReadKind = { readonly kind: "rows"; readonly range: Range } | { readonly kind: "count" } | WindowKind;

/**
 * A read registered with the store. It keeps what the skip test needs of its last adopted run, and of a run a
 * commit group has not adopted yet (`tentative`: a later step of the group tests against it).
 */
export class Read {
	readonly plan: ReadPlan;
	readonly what: ReadKind;
	readonly sink: RunSink;
	/** Which registration of its open read it is. */
	readonly registration: number;
	/** What it keeps of its last adopted run; `undefined` while loading or failed: such a read is never skipped. */
	#adopted: Kept | undefined;
	/** A step's run not adopted yet, with the backend transaction it ran in (a rolled-back group's is stale). */
	#tentative: { readonly transaction: SqliteExecutor; readonly run: ReadRun } | undefined;
	/** The commit index that files it by its kept keys, if one does. */
	#watcher: KeptKeysWatcher | undefined;
	/** A window's `more` requests so far: a run takes the ones the run before it had not. */
	#mores: number;
	/** A window's adopted result: the rows the next step's writes are applied to (its list shows the same array). */
	#latest: ReadResult | undefined;
	/** Where a window stood after its last good adopted run: a failed run moves no end and takes no `more`. */
	#stood: WindowState | undefined;
	/**
	 * A window's load that read only the rows behind its end, with the adopted result it extends: adopted only while
	 * that result is still the one adopted and no commit's run waits for adoption (`coherent`).
	 */
	#behind: { readonly run: ReadRun; readonly latest: ReadResult } | undefined;

	/**
	 * A read of `plan`; `previous`, the registration it replaces (a binding changed), hands a window on what it was
	 * asked and where it stood: a `more` asked before is not lost, a failed run after it heals at its end.
	 */
	constructor(plan: ReadPlan, what: ReadKind, sink: RunSink, registration: number, previous?: Read) {
		this.plan = plan;
		this.what = what;
		this.sink = sink;
		this.registration = registration;
		const asked = what.kind === "window" && what.from.kind === "end" ? what.from.asked : 0;
		this.#mores = previous === undefined ? asked : previous.#mores;
		this.#stood = previous === undefined ? undefined : previous.#stood;
	}

	/** A window takes `first` rows more behind its end at its next run (a load, or a commit's: it runs then). */
	more(): void {
		this.#mores++;
	}

	/** Whether a window was asked for more than its last good adopted run took. */
	get asked(): boolean {
		return this.#stood !== undefined && this.#stood.mores < this.#mores;
	}

	/** How many `more` requests a window's good adopted runs took. */
	get took(): number {
		return this.#stood?.mores ?? 0;
	}

	/** Drops its adopted result: without one it is never skipped, so the next commit over its tables runs it. */
	forget(): void {
		this.#adopted = undefined;
		this.#latest = undefined;
		this.#watcher?.kept(this);
	}

	/** Tells `watcher` from now on whenever `kept` changes. */
	watchKept(watcher: KeptKeysWatcher | undefined): void {
		this.#watcher = watcher;
	}

	/**
	 * The keys of the rows a skip test of this read may compare against: its adopted run's, and a group's run not
	 * adopted yet; `undefined` while some such run is no rows (loading, failed, a count): then no write can be ruled out.
	 */
	kept(): readonly ReadonlySet<unknown>[] | undefined {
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

	/** Runs the read inside a commit step, after its writes: the run, or the failure; it never throws. */
	async run(step: Step, context: Context): Promise<ReadRun> {
		try {
			return await this.fetch(step, context, step.executor);
		} catch (error) {
			return { kind: "failed", error };
		}
	}

	/**
	 * One run on `reader`, counted where it happens; a backend error throws (the store's guarded read takes it).
	 * `transaction`: the commit step's backend transaction it runs in (a window starts from its group's run in it).
	 */
	async fetch(reader: ReadExecutor, context: Context, transaction?: SqliteExecutor): Promise<ReadRun> {
		const metrics = chordMetrics(context.telemetry.metrics);
		metrics.counter("chord.query.runs").add(1);
		const what = this.what;
		if (what.kind === "count") {
			const { sql, params } = this.plan.count();
			const row = await reader.get<{ readonly count: number }>(sql, ...params);
			return { kind: "count", count: row?.count ?? 0 };
		}
		if (what.kind === "window") {
			const latest = this.#latest;
			const stood = this.#stood;
			// A load asked for more beside no commit's run: the rows it has are the database's, only those behind are read.
			if (transaction === undefined && latest !== undefined && latest.kept.window === stood && this.asked) {
				const at = { rows: latest.rows, state: stood! };
				const run = this.#windowed(await loadBehind(this.plan, what.first, at, this.#mores, reader, metrics));
				this.#behind = { run, latest };
				return run;
			}
			const before = this.#windowBefore(transaction);
			return this.#windowed(await runWindow(this.plan, what.first, before, this.#mores, reader, metrics));
		}
		// One row more than asked for: whether a further row exists, and where the range ends.
		const { sql, params } = this.plan.select({ ...what.range, limit: what.range.limit + 1 });
		const stored = await reader.all<StoredRead>(sql, ...params);
		metrics.counter("chord.query.rows").add(stored.length);
		return { kind: "rows", result: this.#result(stored, what.range) };
	}

	/**
	 * Whether `run`, a load's, may be adopted now. A window's is not while a commit's run waits for adoption: that
	 * commit committed after the load began (its adoption follows and would replace the load's rows with ones without
	 * what the load added). One that read only the rows behind the end extends the result still adopted, or nothing.
	 */
	coherent(run: ReadRun): boolean {
		if (this.what.kind !== "window") return true;
		const behind = this.#behind;
		if (behind?.run === run) this.#behind = undefined;
		if (this.#tentative !== undefined) return false;
		return behind?.run !== run || behind.latest === this.#latest;
	}

	/** A step's run, kept for the later steps of its group until it is adopted. */
	ran(transaction: SqliteExecutor, run: ReadRun): void {
		this.#tentative = { transaction, run };
		this.#watcher?.kept(this);
	}

	/**
	 * The step that ran `run` rolled back or was refused: its run goes (its rows and the keys the index filed by it),
	 * unless a later step's run replaced it already.
	 */
	discard(run: ReadRun): void {
		if (this.#tentative?.run !== run) return;
		this.#tentative = undefined;
		this.#watcher?.kept(this);
	}

	/** Takes `run` as its state and hands it to the sink. */
	adopt(run: ReadRun): void {
		if (this.#tentative?.run === run) this.#tentative = undefined;
		this.#behind = undefined;
		this.#adopted = keptOf(run);
		this.#latest = run.kind === "rows" && run.result.kept.window !== undefined ? run.result : undefined;
		if (this.#latest !== undefined) this.#stood = this.#latest.kept.window;
		this.#watcher?.kept(this);
		this.sink.adopt(run, this);
	}

	/** The range its probe asks about: the read's own, ending at the row past its limit when there is one. */
	probed(kept: KeptRows): Range {
		// A count is never probed (slice 14 §3.3), a window follows its writes instead (`follow`).
		const range = (this.what as Extract<ReadKind, { readonly kind: "rows" }>).range;
		return kept.past === undefined ? { ...range, limit: 1 } : { ...range, through: kept.past, limit: 1 };
	}

	/**
	 * A window's run after a step's `changes` (`window.ts`): its rows with the written rows read again by key, `undefined`
	 * when no change can have changed it; a change it cannot follow, or a window that has no result to follow from (or
	 * was asked for more), runs it. Never throws.
	 */
	async follow(changes: readonly Change[], step: Step, context: Context): Promise<ReadRun | undefined> {
		const tentative = this.#tentative?.transaction === step.executor ? this.#tentative.run : undefined;
		const latest = tentative === undefined ? this.#latest : tentative.kind === "rows" ? tentative.result : undefined;
		const state = latest?.kept.window;
		if (latest === undefined || state === undefined || state.mores < this.#mores) return this.run(step, context);
		const metrics = chordMetrics(context.telemetry.metrics);
		try {
			const followed = await followWindow(this.plan, changes, latest, state, step, metrics);
			if (followed === "run") return this.run(step, context);
			return followed === undefined ? undefined : this.#windowed(followed);
		} catch (error) {
			return { kind: "failed", error };
		}
	}

	/**
	 * Where a window's run starts from: the group's latest run in `transaction` when that is a good one, else where its
	 * last good adopted run left it (a failed run in between moved nothing), else the end a list kept (`from`);
	 * `undefined`: a first page. A rolled-back group's run (another transaction) is not used.
	 */
	#windowBefore(transaction: SqliteExecutor | undefined): WindowState | undefined {
		const tentative = this.#tentative;
		const run = tentative !== undefined && tentative.transaction === transaction ? tentative.run : undefined;
		if (run?.kind === "rows" && run.result.kept.window !== undefined) return run.result.kept.window;
		if (this.#stood !== undefined) return this.#stood;
		// Only a window's runs ask where they start.
		const { from } = this.what as WindowKind;
		// Started from a kept end: its first run takes the requests its list had asked (`from.asked`) and the later ones.
		return from.kind === "first" ? undefined : { end: from.end, mores: 0 };
	}

	/** A window's run as a read's: every row it holds, `more` while it has an end. */
	#windowed({ rows, state }: WindowRun): ReadRun {
		const result = this.#result(rows, { limit: rows.length });
		return {
			kind: "rows",
			result: { ...result, more: state.end !== undefined, kept: { ...result.kept, window: state } },
		};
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
