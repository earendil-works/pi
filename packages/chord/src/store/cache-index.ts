// A cached table's indexes (ERNDL-1354, design §10 "Cached tables"): an index's entries (every row of one value,
// complete) for its form (`byEq`, `byPrefix` with its `eq` columns, `contracts/cache-forms.ts`), filed and unfiled as
// rows change and replaced in place when a change leaves a row's entries as they were; an entry of one row is held as
// a small one-row map (`OneRow`), a `Map` only from its second row (most entries of an index by a thing or a party
// hold one row); the table index each mirrors, found at declaration; and its SQL read of an entry by that index (what
// the exactness tests compare the entry with).

import type { CacheValue, IndexForm, IndexWhere } from "../contracts/index.ts";
import type { SqliteValue } from "../sqlite/index.ts";
import type { Column } from "./columns.ts";
import type { Interner } from "./interner.ts";
import { toSqlite } from "./rows.ts";
import { quote, type Statement } from "./sql.ts";
import type { TableDefinition } from "./table.ts";
import { prefixUpperBound } from "./text.ts";

/** A cached row: its cached columns' values (an `opt(...)` column absent when `NULL`), or the owner's mapped record. */
export type CachedRow = { readonly [column: string]: unknown };

/** A row's key in a cache: the key itself for a key of one column, else a short text of interned numbers. */
export type RowKey = string | number;

/**
 * Where a row is filed in an index, as a group's overlay records it: an entry's key, or for a `byPrefix` with `eq`
 * columns the prefix and the values' numbers (an overlay's prefix needs no interned number).
 */
export type Route = CacheValue;

/** No rows: what a read of an absent entry returns, shared and never written. */
export const NO_ROWS: ReadonlyMap<RowKey, CachedRow> = new Map();

/** The separator a `byPrefix` index files rows at: paths end their parts with it. */
const SEPARATOR = "/";

/**
 * The equality part of an index (a `byEq` form's columns, a `byPrefix`'s `eq` columns, an ordered index's `by`) and
 * its `where`: the entry key a row or a read's values make, and the SQL condition of one entry, which the cache's own
 * `where` (`held`) adds to.
 */
export class EqKey {
	readonly columns: readonly string[];
	readonly where: readonly (readonly [column: string, value: CacheValue])[];
	/** The cache's `where`, values stored: in the SQL condition only, as every row the cache holds passes it. */
	readonly #held: readonly (readonly [column: string, value: SqliteValue])[];
	/** Which columns are `str`: their values enter a composite key by their interned numbers. */
	readonly #text: readonly boolean[];
	readonly #interner: Interner;

	constructor(
		columns: readonly Column[],
		where: IndexWhere | undefined,
		held: readonly (readonly [column: string, value: SqliteValue])[],
		interner: Interner,
	) {
		this.columns = columns.map(({ name }) => name);
		this.where = Object.entries(where ?? {});
		this.#held = held;
		this.#text = columns.map(({ type }) => type === "str");
		this.#interner = interner;
	}

	/** Whether `row` is in the index at all: its own columns match `where`. */
	admits(row: CachedRow): boolean {
		// An absent `opt(...)` column's inherited member (`constructor`) is no scalar: it never equals `value` either.
		for (const [column, value] of this.where) if (row[column] !== value) return false;
		return true;
	}

	/** Whether `before` and `after` hold the same values in its columns. */
	same(before: CachedRow, after: CachedRow): boolean {
		for (const column of this.columns) if (before[column] !== after[column]) return false;
		return true;
	}

	/** The entry key of `row` (its text values interned): its value for one column, else `parts`. */
	ofRow(row: CachedRow): CacheValue {
		const { columns } = this;
		return columns.length === 1 ? (row[columns[0]!] as CacheValue) : this.partsOfRow(row);
	}

	/** The entry key of a read's `values`; `undefined` when a text value is held by no row (no entry has it). */
	ofValues(values: readonly CacheValue[]): CacheValue | undefined {
		return values.length === 1 ? values[0] : this.partsOf(values);
	}

	/** `row`'s values as a short text of their numbers (its text values interned). */
	partsOfRow(row: CachedRow): string {
		return this.partsOf(this.columns.map((column) => row[column] as CacheValue))!;
	}

	/** `values` as a short text: text values' interned numbers, integers' digits, booleans' letters, joined by `.`. */
	partsOf(values: readonly CacheValue[]): string | undefined {
		let key = "";
		for (let at = 0; at < values.length; at++) {
			const value = values[at]!;
			const part = this.#text[at]
				? this.#interner.id(value as string)?.toString(36)
				: typeof value === "boolean"
					? value
						? "t"
						: "f"
					: String(value);
			if (part === undefined) return undefined;
			key += `${at === 0 ? "" : "."}${part}`;
		}
		return key;
	}

	/**
	 * The condition of one entry, `"a" = ? AND "b" = ?` and the `where` terms, with its parameters appended to
	 * `params`.
	 */
	condition(values: readonly CacheValue[], params: SqliteValue[]): string[] {
		const terms = this.columns.map((column, at) => {
			params.push(toSqlite(values[at]!));
			return `${quote(column)} = ?`;
		});
		return [...terms, ...this.whereTerms(params)];
	}

	/**
	 * The index's and the cache's `where` terms, `+"c" = ?` each, with their parameters appended to `params`: the unary
	 * `+` keeps SQLite from searching another index of a `where` column (one the cache's `where` loads by), so the read
	 * uses the index it mirrors.
	 */
	whereTerms(params: SqliteValue[]): string[] {
		const own = this.where.map(([column, value]) => [column, toSqlite(value)] as const);
		return heldConditions([...own, ...this.#held], params);
	}
}

/**
 * Equality terms `+"c" = ?` of `pairs` (values stored), their values appended to `params`: the unary `+` keeps SQLite
 * from searching an index of the column (an index's SQL read then uses the index it mirrors; a bulk write's key
 * selection, its own condition's).
 */
export function heldConditions(
	pairs: readonly (readonly [column: string, value: SqliteValue])[],
	params: SqliteValue[],
): string[] {
	return pairs.map(([column, value]) => {
		params.push(value);
		return `+${quote(column)} = ?`;
	});
}

/**
 * An entry of one row: the row and its key, read as a `ReadonlyMap` of that one row, with no allocation per read
 * (two fields where a `Map` holds a hash table; `benchmarks.md`, "Cached tables", measures both). Its row is replaced
 * in place when a change keeps it in the entry.
 */
export class OneRow implements ReadonlyMap<RowKey, CachedRow> {
	readonly key: RowKey;
	row: CachedRow;

	constructor(key: RowKey, row: CachedRow) {
		this.key = key;
		this.row = row;
	}

	get size(): number {
		return 1;
	}

	get(key: RowKey): CachedRow | undefined {
		return key === this.key ? this.row : undefined;
	}

	has(key: RowKey): boolean {
		return key === this.key;
	}

	*entries(): MapIterator<[RowKey, CachedRow]> {
		yield [this.key, this.row];
	}

	*keys(): MapIterator<RowKey> {
		yield this.key;
	}

	*values(): MapIterator<CachedRow> {
		yield this.row;
	}

	[Symbol.iterator](): MapIterator<[RowKey, CachedRow]> {
		return this.entries();
	}

	forEach(
		callback: (row: CachedRow, key: RowKey, map: ReadonlyMap<RowKey, CachedRow>) => void,
		thisArg?: unknown,
	): void {
		callback.call(thisArg, this.row, this.key, this);
	}
}

/** An index entry: one row, or from the second row on its rows by row key. */
type Entry = OneRow | Map<RowKey, CachedRow>;

/**
 * One index of a cache: its entries, each every row of one value (complete), kept by `file`, `unfile` and `replace`
 * as rows change; the table index it mirrors (`mirrors`) and the SQL read of one entry by it (`statement`). A
 * `byPrefix` entry holds its prefix in the owner's interner while it exists (released by value when it goes).
 */
export class CacheIndex {
	readonly name: string;
	readonly form: IndexForm;
	/** The table index its SQL read uses: `"primary key"` or a declared index's name. */
	readonly mirrors: string;
	/** Its equality columns (a `byEq`'s, a `byPrefix`'s `eq`) and its `where`. */
	readonly #eq: EqKey;
	/** A `byPrefix`'s column; `undefined` for a `byEq`. */
	readonly #prefix: string | undefined;
	readonly #interner: Interner;
	readonly #entries = new Map<CacheValue, Entry>();
	readonly #select: string;
	/** Throws once its cache's attempt ended. */
	readonly #live: () => void;

	constructor(
		name: string,
		form: IndexForm,
		mirrors: string,
		eq: EqKey,
		interner: Interner,
		select: string,
		live: () => void,
	) {
		this.name = name;
		this.form = form;
		this.mirrors = mirrors;
		this.#eq = eq;
		this.#prefix = form.kind === "prefix" ? form.column : undefined;
		this.#interner = interner;
		this.#select = select;
		this.#live = live;
	}

	/** The adopted rows of the entry of `values` (a read of the index): complete; `NO_ROWS` when none. */
	get(...values: readonly CacheValue[]): ReadonlyMap<RowKey, CachedRow> {
		this.#live();
		return this.rowsOf(values);
	}

	/** The adopted rows of the entry of `values`, as a view through an overlay reads them. */
	rowsOf(values: readonly CacheValue[]): ReadonlyMap<RowKey, CachedRow> {
		const key = this.#keyOfValues(values);
		return key === undefined ? NO_ROWS : (this.#entries.get(key) ?? NO_ROWS);
	}

	/** Files `row` (its text values interned) under its entries. */
	file(key: RowKey, row: CachedRow): void {
		if (!this.#eq.admits(row)) return;
		if (this.#prefix === undefined) {
			this.#fileAt(this.#eq.ofRow(row), key, row);
			return;
		}
		for (const prefix of prefixesOf(row[this.#prefix] as string)) {
			// Held while its entry exists: its number is the entry key's part.
			const held = this.#interner.acquire(prefix);
			if (!this.#fileAt(this.#prefixKey(held, row), key, row)) this.#interner.release(held);
		}
	}

	/** Unfiles `row` from its entries; an emptied entry goes, with its prefix's hold. */
	unfile(key: RowKey, row: CachedRow): void {
		if (!this.#eq.admits(row)) return;
		if (this.#prefix === undefined) {
			this.#unfileAt(this.#eq.ofRow(row), key, undefined);
			return;
		}
		for (const prefix of prefixesOf(row[this.#prefix] as string)) {
			this.#unfileAt(this.#prefixKey(prefix, row), key, prefix);
		}
	}

	/**
	 * Takes `after` in `before`'s place: in place in the same entries when its routing (`where`, the equality and
	 * prefix columns) is unchanged, else unfiled and filed.
	 */
	replace(key: RowKey, before: CachedRow, after: CachedRow): void {
		const admitted = this.#eq.admits(before);
		const moves =
			admitted !== this.#eq.admits(after) ||
			!this.#eq.same(before, after) ||
			(this.#prefix !== undefined && before[this.#prefix] !== after[this.#prefix]);
		if (moves) {
			this.unfile(key, before);
			this.file(key, after);
			return;
		}
		if (!admitted) return;
		if (this.#prefix === undefined) {
			this.#replaceAt(this.#eq.ofRow(after), key, after);
			return;
		}
		for (const prefix of prefixesOf(after[this.#prefix] as string)) {
			this.#replaceAt(this.#prefixKey(prefix, after), key, after);
		}
	}

	/** Where `row` is filed, as a group's overlay records it (none when `where` leaves it out). */
	routesOf(row: CachedRow): readonly Route[] {
		if (!this.#eq.admits(row)) return [];
		if (this.#prefix === undefined) return [this.#eq.ofRow(row)];
		const prefixes = prefixesOf(row[this.#prefix] as string);
		if (this.#eq.columns.length === 0) return prefixes;
		const parts = this.#eq.partsOfRow(row);
		return prefixes.map((prefix) => `${prefix}\u0000${parts}`);
	}

	/** The route of a read's `values`, as `routesOf` gives it; `undefined`: no row can be there. */
	routeOf(values: readonly CacheValue[]): Route | undefined {
		if (this.#prefix === undefined) return this.#eq.ofValues(values);
		if (this.#eq.columns.length === 0) return values[0];
		const parts = this.#eq.partsOf(values.slice(1));
		return parts === undefined ? undefined : `${values[0] as string}\u0000${parts}`;
	}

	/** How many entries it has (an empty one is released). */
	get size(): number {
		return this.#entries.size;
	}

	/**
	 * The SQL read of the entry of `values`, by the index it mirrors: equalities (`byEq`, a `byPrefix`'s `eq`), and for
	 * a prefix ending at `/` the range `>= p AND < next(p)` (`next` the prefix with its last code point incremented,
	 * code-point order), for one that does not its own value alone (no row has it as a `/`-ending prefix).
	 */
	statement(values: readonly CacheValue[]): Statement {
		const params: SqliteValue[] = [];
		if (this.#prefix === undefined) {
			return { sql: `${this.#select} WHERE ${this.#eq.condition(values, params).join(" AND ")}`, params };
		}
		const equal = this.#eq.columns.map((column, at) => {
			params.push(toSqlite(values[at + 1]!));
			return `${quote(column)} = ?`;
		});
		const range = prefixRange(this.#prefix, values[0] as string, params);
		const where = this.#eq.whereTerms(params);
		return { sql: `${this.#select} WHERE ${[...equal, range, ...where].join(" AND ")}`, params };
	}

	/** The entry key of a read's `values`; `undefined` when a text value is held by nothing (no entry has it). */
	#keyOfValues(values: readonly CacheValue[]): CacheValue | undefined {
		if (this.#prefix === undefined) return this.#eq.ofValues(values);
		const prefix = values[0] as string;
		if (this.#eq.columns.length === 0) return prefix;
		const id = this.#interner.id(prefix);
		const parts = this.#eq.partsOf(values.slice(1));
		return id === undefined || parts === undefined ? undefined : `${id.toString(36)}:${parts}`;
	}

	/** The entry key of `prefix` (held in the interner) for `row`: the prefix, or its number and the `eq` values'. */
	#prefixKey(prefix: string, row: CachedRow): CacheValue {
		if (this.#eq.columns.length === 0) return prefix;
		return `${this.#interner.id(prefix)!.toString(36)}:${this.#eq.partsOfRow(row)}`;
	}

	/** Files `row` (row key `key`) in entry `at`: a one-row entry when new (returns `true`), a `Map` from its second. */
	#fileAt(at: CacheValue, key: RowKey, row: CachedRow): boolean {
		const entry = this.#entries.get(at);
		if (entry === undefined) {
			this.#entries.set(at, new OneRow(key, row));
			return true;
		}
		if (entry instanceof OneRow) {
			this.#entries.set(
				at,
				new Map([
					[entry.key, entry.row],
					[key, row],
				]),
			);
		} else entry.set(key, row);
		return false;
	}

	/** Unfiles row key `key` from entry `at`: a `Map` left with one row becomes a one-row entry; an emptied one goes. */
	#unfileAt(at: CacheValue, key: RowKey, prefix: string | undefined): void {
		const entry = this.#entries.get(at)!;
		if (entry instanceof OneRow) {
			this.#entries.delete(at);
			if (prefix !== undefined) this.#interner.release(prefix);
			return;
		}
		entry.delete(key);
		if (entry.size > 1) return;
		const [kept, row] = entry.entries().next().value!;
		this.#entries.set(at, new OneRow(kept, row));
	}

	/** Takes `row` in the place of row key `key`'s row in entry `at`. */
	#replaceAt(at: CacheValue, key: RowKey, row: CachedRow): void {
		const entry = this.#entries.get(at)!;
		if (entry instanceof OneRow) entry.row = row;
		else entry.set(key, row);
	}
}

/** The condition of a `byPrefix` entry `prefix` over `column`, its parameters appended to `params`. */
function prefixRange(column: string, prefix: string, params: SqliteValue[]): string {
	const name = quote(column);
	params.push(prefix);
	if (!prefix.endsWith(SEPARATOR)) return `${name} = ?`;
	const upper = prefixUpperBound(prefix);
	if (upper === undefined) return `${name} >= ?`;
	params.push(upper);
	return `${name} >= ? AND ${name} < ?`;
}

/** The `/`-ending prefixes of `value` and `value` itself: `pi/a/s/` gives `pi/`, `pi/a/`, `pi/a/s/`. */
export function prefixesOf(value: string): string[] {
	const prefixes: string[] = [];
	for (let at = value.indexOf(SEPARATOR); at !== -1; at = value.indexOf(SEPARATOR, at + 1)) {
		prefixes.push(value.slice(0, at + 1));
	}
	if (!value.endsWith(SEPARATOR)) prefixes.push(value);
	return prefixes;
}

/**
 * The table index whose leading columns are `leading` (in any order) and whose next ones are `then` (in order): the
 * primary key (`"primary key"`) or a declared index (each ends with the key); `undefined` when none is.
 */
export function mirroredIndex(
	definition: TableDefinition,
	leading: readonly string[],
	then: readonly string[],
): string | undefined {
	const candidates: [string, readonly string[]][] = [["primary key", definition.key]];
	for (const [name, columns] of definition.indexes) {
		candidates.push([name, [...columns, ...definition.key.filter((column) => !columns.includes(column))]]);
	}
	for (const [name, columns] of candidates) {
		if (columns.length < leading.length + then.length) continue;
		const head = new Set(columns.slice(0, leading.length));
		if (!leading.every((column) => head.has(column))) continue;
		if (then.every((column, at) => columns[leading.length + at] === column)) return name;
	}
	return undefined;
}
