// Cached tables in the commit step (ERNDL-1354, design §10 "Cached tables"): the step names the keys a commit changes
// in each cached table (a keyed write its key; a bulk write, before it runs, the keys of its condition, selected in the
// step's transaction), and after the commit's writes reads each one's final row back by key, so the database decides
// the stored values (no second evaluator). The changes become the step's part of its group's overlay and are adopted
// after `COMMIT`, in queue order, inside the commit's batch, where the cache tells its listeners; a refused or
// rolled-back step adopts nothing. An untouched cached table costs a commit nothing.

import type { Context } from "../context/index.ts";
import { NO_ITEMS } from "../lists.ts";
import type { SqliteExecutor, SqliteValue } from "../sqlite/index.ts";
import { chordMetrics } from "../telemetry.ts";
import { type CacheChange, READ_BACK_KEYS, type TableCache } from "./cache.ts";
import type { Overlay } from "./cache-overlay.ts";
import type { WhereNode } from "./expression.ts";
import { quote, whereSql } from "./sql.ts";
import type { StagedWrite, Step } from "./step.ts";
import type { TableChanges } from "./table-changes.ts";
import type { StoreWrite } from "./writes.ts";

/**
 * Stages, right before a bulk write to `table` (an `updateWhere` assigning `assigned`, or a `deleteWhere`:
 * `undefined`), the selection of the keys it changes: in the step, when a cache keeps the table current and the write
 * can change a cached column, the keys of the rows matching `where`, with the condition the write then uses (at its
 * search's cost).
 */
export function stageChangedKeys(
	table: string,
	key: readonly string[],
	where: WhereNode,
	assigned: readonly string[] | undefined,
): StagedWrite {
	return {
		order: "write",
		apply: async (step) => {
			const cache = step.cached(table);
			if (cache === undefined || (assigned !== undefined && !cache.caches(assigned))) return NO_ITEMS;
			await selectKeys(step, cache, where, key);
			return NO_ITEMS;
		},
	};
}

/** Adds the keys of `cache`'s rows matching `where` (in the step's transaction) to the step's changed keys. */
async function selectKeys(step: Step, cache: TableCache, where: WhereNode, key: readonly string[]): Promise<void> {
	const params: SqliteValue[] = [];
	const condition = whereSql(where, params);
	const rows = await step.all<{ readonly [column: string]: SqliteValue }>(
		`SELECT ${key.map(quote).join(", ")} FROM ${quote(cache.table)} WHERE ${condition}`,
		...params,
	);
	const keys = step.changedKeys(cache);
	for (const row of rows) {
		const values = key.map((column) => row[column]!);
		// A key's identity is its values' JSON in key order (`EncodedKey.id`): a keyed write of it is the same key.
		keys.set(JSON.stringify(values), values);
	}
}

/** Adds the keys of table `table`'s rows holding `value` in `column` to the step's changed keys, when it is cached. */
export async function changedKeysOf(
	step: Step,
	table: string,
	key: readonly string[],
	column: string,
	value: string,
): Promise<void> {
	const cache = step.cached(table);
	if (cache === undefined) return;
	await selectKeys(step, cache, { eq: [column, value] }, key);
}

/** One step's changes to one cache, registered before its read-back starts (a failure midway releases what it took). */
type Applied = { readonly cache: TableCache; readonly changes: CacheChange[] };

/**
 * The caches' part of one commit: `write` runs in the commit step after the commit's own writes and reads back the
 * changed keys of every cached table; `adopt` hands each cache its changes inside the commit's batch. A transaction
 * stages it when it wrote tables (`tables`, its keyed writes' keys taken in the step), a host data operation with its
 * reads (`tables` undefined: its writes named their keys).
 */
export class CacheRefresh {
	readonly #tables: readonly TableChanges[] | undefined;
	readonly #context: Context;
	/** The last application's changes, and the backend transaction it ran in. */
	#applied: Applied[] = [];
	#transaction: SqliteExecutor | undefined;
	/** The staged write that reads back; it writes nothing and records nothing in the outbox. */
	readonly write: StagedWrite;

	constructor(tables: readonly TableChanges[] | undefined, context: Context) {
		this.#tables = tables;
		this.#context = context;
		this.write = { order: "write", apply: (step) => this.#refresh(step) };
	}

	async #refresh(step: Step): Promise<readonly StoreWrite[]> {
		// A grouped commit that rolled back applies again alone (store.ts): only the last application counts.
		this.#release();
		for (const changes of this.#tables ?? []) {
			const cache = step.cached(changes.handle.sql.table);
			if (cache !== undefined) changes.addChangedKeys(cache, step.changedKeys(cache));
		}
		const changed = step.changed;
		if (changed === undefined) return NO_ITEMS;
		this.#transaction = step.executor;
		for (const [cache, keys] of changed) {
			const applied: Applied = { cache, changes: [] };
			this.#applied.push(applied);
			await readBack(cache, keys, step, applied.changes, this.#context);
		}
		return NO_ITEMS;
	}

	/**
	 * Adopts each cache's changes, then tells each cache's listeners, inside the commit's batch: a listener reading
	 * another cache of the commit finds it adopted too.
	 */
	adopt(): void {
		const applied = this.#applied.filter(({ changes }) => changes.length > 0);
		this.#applied = [];
		for (const { cache, changes } of applied) cache.adopt(changes, this.#context);
		for (const { cache, changes } of applied) cache.tell(changes);
	}

	committed(): void {}

	/** The commit was refused or rolled back: its changes go, with their interned values and its group's overlays. */
	discarded(): void {
		this.#release();
	}

	/** Lets go of the last application (rolled back or refused): its rows' interned values, its group's overlays. */
	#release(): void {
		for (const { cache, changes } of this.#applied) {
			for (const { after } of changes) if (after !== undefined) cache.release(after);
			cache.dropOverlay(this.#transaction!);
		}
		this.#applied = [];
	}
}

/**
 * The changes of `keys` (stored values by identity) to `cache`: each key's final row read back in the step's
 * transaction, `READ_BACK_KEYS` keys a statement (an absent row a deletion; a mapped cache's record of it), its row
 * before taken from the group's overlay or the adopted rows; a row equal in every cached column (a record in every
 * field) is no change. Each change is recorded in the group's overlay and appended to `changes` as it is made (its
 * row after interned), so a failure midway leaves what it took to be released. Counts the rows read back.
 */
async function readBack(
	cache: TableCache,
	keys: ReadonlyMap<string, readonly SqliteValue[]>,
	step: Step,
	changes: CacheChange[],
	context: Context,
): Promise<void> {
	const group = cache.overlayAt(step.executor);
	const batch: [id: string, params: readonly SqliteValue[]][] = [];
	for (const entry of keys) {
		batch.push(entry);
		if (batch.length < READ_BACK_KEYS) continue;
		await readBatch(cache, batch, group, step, changes, context);
		batch.length = 0;
	}
	if (batch.length > 0) await readBatch(cache, batch, group, step, changes, context);
	chordMetrics(context.telemetry.metrics).counter("chord.cache.read_back").add(keys.size);
}

/**
 * The changes of one `batch` of keys (by identity, at most `READ_BACK_KEYS`), read by one statement: a short batch
 * repeats its last key, so every batch binds `READ_BACK_KEYS` keys and the statement is prepared once; a batch of one
 * key (a keyed write's) is its point lookup. `group` is the overlay of the group's earlier steps.
 */
async function readBatch(
	cache: TableCache,
	batch: readonly (readonly [id: string, params: readonly SqliteValue[]])[],
	group: Overlay | undefined,
	step: Step,
	changes: CacheChange[],
	context: Context,
): Promise<void> {
	const found = new Map<string, { readonly [column: string]: SqliteValue }>();
	if (batch.length === 1) {
		const [id, key] = batch[0]!;
		const row = await step.get<{ readonly [column: string]: SqliteValue }>(cache.readBack.one, ...key);
		if (row !== undefined) found.set(id, row);
	} else {
		const params: SqliteValue[] = [];
		for (let at = 0; at < READ_BACK_KEYS; at++) params.push(...batch[Math.min(at, batch.length - 1)]![1]);
		const rows = await step.all<{ readonly [column: string]: SqliteValue }>(cache.readBack.many, ...params);
		// A key's identity is its values' JSON in key order (`EncodedKey.id`), as the changed keys hold it.
		for (const row of rows) found.set(JSON.stringify(cache.key.map((column) => row[column]!)), row);
	}
	const { filings } = cache;
	for (const [id, key] of batch) {
		const stored = found.get(id);
		const known = cache.keyOfParams(key);
		const pending = known === undefined ? undefined : group?.row(known);
		const before = pending !== undefined ? pending.row : known === undefined ? undefined : cache.adopted(known);
		const after = stored === undefined ? undefined : cache.recordOf(stored, context);
		if (after === undefined ? before === undefined : before !== undefined && cache.same(before, after)) continue;
		if (after !== undefined) cache.intern(after);
		const change: CacheChange = { key: after === undefined ? known! : cache.keyOfRow(after), before, after };
		changes.push(change);
		cache.overlayFor(step.executor).record(change, filings);
	}
}
