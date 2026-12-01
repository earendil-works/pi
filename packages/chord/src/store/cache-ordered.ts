// A cached table's ordered indexes (ERNDL-1354, design §10 "Cached tables"): per `byEq` entry, its rows as one flat
// array in a declared order (the order columns, then the key; one direction), built in bulk at activation (each entry
// sorted once) and kept by commits: a row whose entry and place are unchanged is replaced in its slot, one that moves
// within its entry shifts only the slots between its places, any other change is a splice out and one in; each counts
// the slots it moved. Also: the table index it mirrors (the `by` columns, then the order: SQLite serves the entry in
// order with no temporary B-tree) and the SQL read of one entry in that order. There is no ordered prefix index:
// SQLite cannot serve a prefix range in another column's order, so a walk under a prefix is a merge of ordered entries.

import type { ByEq, CacheValue } from "../contracts/index.ts";
import type { SqliteValue } from "../sqlite/index.ts";
import type { CachedRow, EqKey, Route, RowKey } from "./cache-index.ts";
import type { Columns, IndexColumn } from "./columns.ts";
import { quote, type Statement } from "./sql.ts";
import { compareText } from "./text.ts";

/** The ordered indexes a cache over columns `C` may declare: over index columns of the table (among fields `F`). */
export type OrderedFormOf<C extends Columns, F extends string = keyof C & string> = {
	readonly by: ByEq<readonly (IndexColumn<C> & F)[]>;
	readonly order: readonly (IndexColumn<C> & F)[];
	readonly direction?: "asc" | "desc";
};

/** No rows: what a read of an absent entry returns, shared and never written. */
export const NO_ORDERED_ROWS: readonly CachedRow[] = [];

/** One column of an effective order, and whether its values are text (compared by code point, as SQLite does). */
export type OrderColumn = { readonly name: string; readonly text: boolean };

/** What an adoption's work on ordered arrays did: its splices and the slots they moved, counted by the arrays. */
export type Shifts = { splices: number; slots: number };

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
	readonly #entries = new Map<CacheValue, CachedRow[]>();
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
		return this.rowsOf(values);
	}

	/** The adopted rows of the entry of `values`, as a view through an overlay reads them. */
	rowsOf(values: readonly CacheValue[]): readonly CachedRow[] {
		const entry = this.#eq.ofValues(values);
		return entry === undefined ? NO_ORDERED_ROWS : (this.#entries.get(entry) ?? NO_ORDERED_ROWS);
	}

	/** Adds `row` to its entry unsorted (a load; `settle` sorts every entry once). */
	load(row: CachedRow): void {
		if (!this.#eq.admits(row)) return;
		const entry = this.#eq.ofRow(row);
		const rows = this.#entries.get(entry);
		if (rows === undefined) this.#entries.set(entry, [row]);
		else rows.push(row);
	}

	/** Sorts every entry once, after a load. */
	settle(): void {
		for (const rows of this.#entries.values()) rows.sort((a, b) => this.compare(a, b));
	}

	/** Splices `row` into its entry's array at its place, counted in `shifts`. */
	file(row: CachedRow, shifts: Shifts): void {
		if (!this.#eq.admits(row)) return;
		const entry = this.#eq.ofRow(row);
		let rows = this.#entries.get(entry);
		if (rows === undefined) {
			rows = [];
			this.#entries.set(entry, rows);
		}
		const at = this.#place(rows, row);
		rows.splice(at, 0, row);
		shifts.splices++;
		shifts.slots += rows.length - 1 - at;
	}

	/** Splices `row` out of its entry's array (an emptied entry goes), counted in `shifts`. */
	unfile(row: CachedRow, shifts: Shifts): void {
		if (!this.#eq.admits(row)) return;
		const entry = this.#eq.ofRow(row);
		const rows = this.#entries.get(entry)!;
		const at = this.#slotOf(rows, row);
		rows.splice(at, 1);
		shifts.splices++;
		shifts.slots += rows.length - at;
		if (rows.length === 0) this.#entries.delete(entry);
	}

	/**
	 * Takes `after` in `before`'s place: in its slot when its entry and its place are unchanged; shifting the slots
	 * between its old and new place when only its place changed; else a splice out and one in. Counted in `shifts`.
	 */
	replace(before: CachedRow, after: CachedRow, shifts: Shifts): void {
		const admitted = this.#eq.admits(before);
		if (admitted !== this.#eq.admits(after) || !this.#eq.same(before, after)) {
			this.unfile(before, shifts);
			this.file(after, shifts);
			return;
		}
		if (!admitted) return;
		const rows = this.#entries.get(this.#eq.ofRow(before))!;
		const from = this.#slotOf(rows, before);
		// Where `after` goes among the others: its place in the array, less one when that is behind its own slot (an
		// unchanged order is its slot: no second search).
		const place = this.compare(before, after) === 0 ? from + 1 : this.#place(rows, after);
		const to = place > from ? place - 1 : place;
		// Its place is its slot (its order unchanged, or the newest bumped again): written there, nothing moved.
		if (to === from) {
			rows[from] = after;
			return;
		}
		// A plain loop: V8 runs `copyWithin` on an array of objects by its generic path, slot by slot (ERNDL-1382: half
		// of a reordering update's time, a seventh after this loop).
		if (to > from) for (let at = from; at < to; at++) rows[at] = rows[at + 1]!;
		else for (let at = from; at > to; at--) rows[at] = rows[at - 1]!;
		rows[to] = after;
		shifts.splices++;
		shifts.slots += Math.abs(to - from);
	}

	/** Where `row` is filed, as a group's overlay records it (one entry, or none when `where` leaves it out). */
	routesOf(row: CachedRow): readonly Route[] {
		return this.#eq.admits(row) ? [this.#eq.ofRow(row)] : [];
	}

	/** The route of a read's `values`, as `routesOf` gives it; `undefined`: no row can be there. */
	routeOf(values: readonly CacheValue[]): Route | undefined {
		return this.#eq.ofValues(values);
	}

	/**
	 * The adopted rows of the entry of `values` with a group's `patches` laid over them (its rows by row key, `undefined`
	 * for a row gone; `keyOf` the cache's row key), in the order: the patched rows found and placed by binary search.
	 */
	patched(
		values: readonly CacheValue[],
		patches: ReadonlyMap<RowKey, { readonly row: CachedRow | undefined }>,
		adopted: (key: RowKey) => CachedRow | undefined,
	): CachedRow[] {
		const entry = this.#eq.ofValues(values);
		const rows = [...this.rowsOf(values)];
		for (const key of patches.keys()) {
			// A patched row the entry holds adopted leaves its slot; the patch says where it is now.
			const before = adopted(key);
			if (before === undefined || !this.#eq.admits(before) || this.#eq.ofRow(before) !== entry) continue;
			rows.splice(this.#slotOf(rows, before), 1);
		}
		for (const { row } of patches.values()) if (row !== undefined) rows.splice(this.#place(rows, row), 0, row);
		return rows;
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

	/** The SQL read of the entry of `values` in the order, by the index it mirrors (no order: one row per entry). */
	statement(values: readonly CacheValue[]): Statement {
		const params: SqliteValue[] = [];
		const where = this.#eq.condition(values, params).join(" AND ");
		if (this.#order.length === 0) return { sql: `${this.#select} WHERE ${where}`, params };
		const direction = this.#sign === 1 ? "ASC" : "DESC";
		const order = this.#order.map(({ name }) => `${quote(name)} ${direction}`).join(", ");
		return { sql: `${this.#select} WHERE ${where} ORDER BY ${order}`, params };
	}

	/** The slot of `row` (filed) in `rows`: the order is total (the key ends it), so its place holds it. */
	#slotOf(rows: readonly CachedRow[], row: CachedRow): number {
		return this.#place(rows, row) - 1;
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
