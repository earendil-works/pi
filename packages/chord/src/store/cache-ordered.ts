// A cached table's ordered indexes (ERNDL-1354, design §10 "Cached tables"): per `byEq` entry, its rows as one flat
// array in a declared order (the order columns, then the key; one direction), spliced as rows change; the table index
// it mirrors (the `by` columns, then the order: SQLite serves the entry in order with no temporary B-tree); and the
// SQL read of one entry in that order. There is no ordered prefix index: SQLite cannot serve a prefix range in another
// column's order, so a walk under a prefix is a merge of ordered entries (the queries item's).

import type { SqliteValue } from "../sqlite/index.ts";
import type { ByEq, CachedRow, CacheValue, EntryKey, EqKey } from "./cache-index.ts";
import type { Columns, IndexColumn } from "./columns.ts";
import { quote, type Statement } from "./sql.ts";
import { compareText } from "./text.ts";

/** An ordered index's declaration: the entries' `byEq`, the order's columns and its one direction. */
export type OrderedForm<Cols extends readonly string[] = readonly string[]> = {
	readonly by: ByEq<Cols>;
	/** The order's columns, before the key columns not among them (so the order is total). */
	readonly order: readonly string[];
	/** One direction for every column of the order, as SQL indexes have it (`"asc"` by default). */
	readonly direction?: "asc" | "desc";
};

/** The ordered indexes a cache over columns `C` may declare: over index columns of the table. */
export type OrderedFormOf<C extends Columns> = {
	readonly by: ByEq<readonly IndexColumn<C>[]>;
	readonly order: readonly IndexColumn<C>[];
	readonly direction?: "asc" | "desc";
};

/** No rows: what a read of an absent entry returns, shared and never written. */
export const NO_ORDERED_ROWS: readonly CachedRow[] = [];

/** One column of an effective order, and whether its values are text (compared by code point, as SQLite does). */
export type OrderColumn = { readonly name: string; readonly text: boolean };

/**
 * One ordered index of a cache: per entry, its rows sorted by the effective order (the declared columns, then the key
 * columns not among them and not fixed by the entry), the table index it mirrors and its SQL read.
 */
export class OrderedIndex {
	readonly name: string;
	/** The table index its SQL read uses. */
	readonly mirrors: string;
	readonly #eq: EqKey;
	readonly #order: readonly OrderColumn[];
	/** 1 ascending, -1 descending. */
	readonly #sign: number;
	readonly #entries = new Map<EntryKey, CachedRow[]>();
	readonly #select: string;
	/** Throws once its cache's attempt ended. */
	readonly #live: () => void;

	constructor(
		name: string,
		mirrors: string,
		eq: EqKey,
		order: readonly OrderColumn[],
		direction: "asc" | "desc",
		select: string,
		live: () => void,
	) {
		this.name = name;
		this.mirrors = mirrors;
		this.#eq = eq;
		this.#order = order;
		this.#sign = direction === "asc" ? 1 : -1;
		this.#select = select;
		this.#live = live;
	}

	/** The adopted rows of the entry of `values` in the order (a read): the live array, valid until the next adoption. */
	rows(...values: readonly CacheValue[]): readonly CachedRow[] {
		this.#live();
		return this.rowsAt(this.entryOf(values));
	}

	/** Splices `row` into its entry's array at its place; returns the slots the splice moved. */
	file(row: CachedRow): number {
		if (!this.#eq.admits(row)) return 0;
		const entry = this.#eq.ofRow(row);
		let rows = this.#entries.get(entry);
		if (rows === undefined) {
			rows = [];
			this.#entries.set(entry, rows);
		}
		const at = this.#place(rows, row);
		rows.splice(at, 0, row);
		return rows.length - 1 - at;
	}

	/** Splices `row` out of its entry's array (an emptied entry goes); returns the slots the splice moved. */
	unfile(row: CachedRow): number {
		if (!this.#eq.admits(row)) return 0;
		const entry = this.#eq.ofRow(row);
		const rows = this.#entries.get(entry)!;
		// The order is total (the key ends it): the row's place holds the row.
		const at = this.#place(rows, row) - 1;
		rows.splice(at, 1);
		if (rows.length === 0) this.#entries.delete(entry);
		return rows.length - at;
	}

	/** The entries `row` is filed under (one, or none when `where` leaves it out). */
	entriesOf(row: CachedRow): readonly EntryKey[] {
		return this.#eq.admits(row) ? [this.#eq.ofRow(row)] : [];
	}

	/** The entry key of a read's `values` (`undefined`: no entry can have it). */
	entryOf(values: readonly CacheValue[]): EntryKey | undefined {
		return this.#eq.ofValues(values);
	}

	/** The rows of `entry` in the order: the live array, valid until the next adoption; `NO_ORDERED_ROWS` when none. */
	rowsAt(entry: EntryKey | undefined): readonly CachedRow[] {
		return entry === undefined ? NO_ORDERED_ROWS : (this.#entries.get(entry) ?? NO_ORDERED_ROWS);
	}

	/** How many entries it has (an empty one is released). */
	get size(): number {
		return this.#entries.size;
	}

	/** Negative when `a` sorts before `b`, positive after, 0 for one key. */
	compare(a: CachedRow, b: CachedRow): number {
		for (const { name, text } of this.#order) {
			const x = a[name] as CacheValue;
			const y = b[name] as CacheValue;
			if (x === y) continue;
			const compared = text ? compareText(x as string, y as string) : x < y ? -1 : 1;
			return compared * this.#sign;
		}
		return 0;
	}

	/** The SQL read of the entry of `values` in the order, by the index it mirrors. */
	statement(values: readonly CacheValue[]): Statement {
		const params: SqliteValue[] = [];
		const direction = this.#sign === 1 ? "ASC" : "DESC";
		const order = this.#order.map(({ name }) => `${quote(name)} ${direction}`).join(", ");
		return { sql: `${this.#select} WHERE ${this.#eq.condition(values, params)} ORDER BY ${order}`, params };
	}

	/** Where `row` goes in `rows`: after every row that sorts before or at it (binary search). */
	#place(rows: readonly CachedRow[], row: CachedRow): number {
		let low = 0;
		let high = rows.length;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (this.compare(rows[middle]!, row) <= 0) low = middle + 1;
			else high = middle;
		}
		return low;
	}
}
