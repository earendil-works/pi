// The records of values pushed from the config files to seeded kinds (`PolicyPushed`, target §4 "Policy"): the last
// file value pushed per kind and field, so a field is pushed again only once the file's value differs. Held in memory
// (a row per field a file sets, read whole at open) and written through the store's restore gate. Removals are the
// store's own bookkeeping, apart from any pusher: at each install the fields no layer's `kinds` entry names any more
// are noted removed at that install's generation, synchronously, and their rows deleted in one transaction. The config
// reader counts generations per process, so none is stored: a row written since open carries its generation in memory
// (`stamped`), one present at open reads older than every install; a record older than its field's removal reads as
// absent (a field named again is pushed again even while the delete waits), and a write for a generation older than
// its field's removal is refused (a receipt from before a re-add).

import {
	type Context,
	invalid,
	type JsonValue,
	type KindName,
	query,
	type TableOf,
	type Tx,
} from "@earendil-works/p4/v1";
import { PolicyPushed } from "./tables.ts";

/** A pushed value as the store keeps it: the value, and the generation that wrote it (`undefined`: before open). */
type Pushed = { readonly value: JsonValue; readonly stamped: number | undefined };

/** A transaction through the store's restore gate. */
export type GatedTransact = <T>(body: (tx: Tx) => Promise<T>, ctx: Context) => Promise<T>;

/** The pushed values of one store attempt (see the file's head). */
export class PushRecords {
	readonly #table: TableOf<typeof PolicyPushed>;
	readonly #transact: GatedTransact;
	/** Every row, by kind and field. */
	readonly #rows = new Map<KindName, Map<string, Pushed>>();
	/**
	 * Each removed field's latest removal, by kind and field: bounded by the fields the kinds declare (a record exists
	 * only for a field its kind declared), never by the number of installs.
	 */
	readonly #removed = new Map<KindName, Map<string, number>>();

	constructor(table: TableOf<typeof PolicyPushed>, transact: GatedTransact) {
		this.#table = table;
		this.#transact = transact;
	}

	/** Reads every row (as the store opens, in its transaction `tx`). */
	async load(tx: Tx): Promise<void> {
		for await (const row of tx.rows(this.#table, query(PolicyPushed))) {
			rowsOf(this.#rows, row.kind).set(row.field, { value: row.value as JsonValue, stamped: undefined });
		}
	}

	/** Kind `kind`'s records, by field: a record older than its field's removal reads as absent. */
	of(kind: KindName): ReadonlyMap<string, JsonValue> {
		const rows = this.#rows.get(kind);
		const records = new Map<string, JsonValue>();
		if (rows === undefined) return records;
		const removed = this.#removed.get(kind);
		for (const [field, { value, stamped }] of rows) {
			const at = removed?.get(field);
			if (at === undefined || (stamped !== undefined && stamped >= at)) records.set(field, value);
		}
		return records;
	}

	/**
	 * The install of generation `generation`, whose layers name `named` (each kind's fields some `kinds` entry sets):
	 * every stored field they don't name is noted removed now, then the rows older than the removal deleted in one
	 * transaction (none when nothing is to drop).
	 */
	removeUnnamed(named: ReadonlyMap<KindName, ReadonlySet<string>>, generation: number, ctx: Context): Promise<void> {
		const drop: { kind: KindName; field: string }[] = [];
		for (const [kind, rows] of this.#rows) {
			for (const [field, { stamped }] of rows) {
				if (named.get(kind)?.has(field) === true) continue;
				rowsOf(this.#removed, kind).set(field, generation);
				if (stamped === undefined || stamped < generation) drop.push({ kind, field });
			}
		}
		if (drop.length === 0) return Promise.resolve();
		return this.#transact(async (tx) => {
			// Rows written since (a re-add's push at a later generation) stay.
			const due = drop.filter(({ kind, field }) => {
				const stamped = this.#rows.get(kind)?.get(field)?.stamped;
				return stamped === undefined || stamped < generation;
			});
			for (const key of due) tx.delete(this.#table, key);
			// Gone from memory in the body (the next body sees it); a failed commit leaves them read as absent, so they are
			// pushed again: never a value kept that the database lost.
			for (const { kind, field } of due) this.#rows.get(kind)?.delete(field);
		}, ctx);
	}

	/** Clears kind `kind`'s records of `fields` (before a push: a crash from here pushes them again). */
	clear(kind: KindName, fields: readonly string[], ctx: Context): Promise<void> {
		const rows = this.#rows.get(kind);
		const present = fields.filter((field) => rows?.has(field) === true);
		if (present.length === 0) return Promise.resolve();
		return this.#transact(async (tx) => {
			for (const field of present) tx.delete(this.#table, { kind, field });
			for (const field of present) rows!.delete(field);
		}, ctx);
	}

	/**
	 * Records `value` as pushed to kind `kind`'s field `field` by a step of generation `generation`, in a transaction of
	 * its own; refused (`invalid`) when the field was removed at a later generation (a receipt from before a re-add).
	 */
	set(kind: KindName, field: string, value: JsonValue, generation: number, ctx: Context): Promise<void> {
		const wrote: Pushed = { value, stamped: generation };
		let before: Pushed | undefined;
		return this.#transact(async (tx) => {
			const removed = this.#removed.get(kind)?.get(field);
			if (removed !== undefined && removed > generation)
				throw invalid("args", `things: ${kind}'s ${field} was removed from the files after this push`);
			tx.put(this.#table, { kind, field, value });
			// Bodies run one at a time on the store's line: the next one sees this row.
			const rows = rowsOf(this.#rows, kind);
			before = rows.get(field);
			rows.set(field, wrote);
		}, ctx).catch((error: unknown) => {
			// A failed commit: the row as the database has it, unless a later write replaced it.
			const rows = this.#rows.get(kind);
			if (rows?.get(field) === wrote) {
				if (before === undefined) rows.delete(field);
				else rows.set(field, before);
			}
			throw error;
		});
	}
}

/** `map`'s entry for `kind`, made when missing. */
function rowsOf<V>(map: Map<KindName, Map<string, V>>, kind: KindName): Map<string, V> {
	let rows = map.get(kind);
	if (rows === undefined) {
		rows = new Map();
		map.set(kind, rows);
	}
	return rows;
}
