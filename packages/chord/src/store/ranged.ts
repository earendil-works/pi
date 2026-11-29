// What a range's or a count's read keeps (slice 14 §3.3): what its last adopted run and a commit group's run not
// adopted yet kept for the skip test (`skip.ts`), the keys, pairs and bound of a range's rows, not the rows. A commit
// skip-tests it and, unless it skips, its read runs again. A list's window is the other keeper (`window.ts`).

import type { Context } from "../context/index.ts";
import type { SqliteExecutor } from "../sqlite/index.ts";
import type { ChordMetrics } from "../telemetry.ts";
import type { Keeper, KeptFiling, ReadExecutor, ReadKind, ReadRun, Refreshed } from "./read.ts";
import type { KeyView } from "./read-index.ts";
import { identity, type Position, type Range, type ReadPlan, type StoredRead, type Use } from "./read-plan.ts";
import { type Change, skips } from "./skip.ts";
import type { Step } from "./step.ts";
import type { WindowKind } from "./window.ts";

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
	/** The range it is of: a probe asks about it (slice 14 §3.3). */
	readonly range: Range;
	/** The position of the row past `limit`, when there is one: the read's range ends there. */
	readonly past: Position | undefined;
};

/** What a read keeps of an adopted run: its rows' keys, or that it counted. */
export type Kept = KeptRows | { readonly kind: "count" };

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
		const kept: KeptRows = { kind: "rows", keys, paired: paired ?? NOTHING_PAIRED, range, past };
		return { rows: more ? stored.slice(0, range.limit) : stored, more, kept, ids };
	}
}

/** What a count keeps: nothing but that it has a result. */
const COUNTED: Kept = { kind: "count" };

/** What a read keeps of `run`: `undefined` for a failed one. */
function keptOf(run: ReadRun): Kept | undefined {
	return run.kind === "rows" ? run.result.kept : run.kind === "count" ? COUNTED : undefined;
}

/** No use pairs with another table: the shared empty map. */
const NOTHING_PAIRED: ReadonlyMap<Use, ReadonlySet<unknown>> = new Map();
