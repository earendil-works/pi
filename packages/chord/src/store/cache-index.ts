// A cached table's indexes (ERNDL-1354, design §10 "Cached tables"): the two forms an index is declared with,
// `byEq(...columns, { where? })` and `byPrefix(column, { where? })`, over the row's own cached columns and never a
// function; an index's entries (every row of one value, complete), filed and unfiled as rows change; the table index
// each mirrors, found at declaration; and its SQL read, which loads an entry from disk by that index.

import type { SqliteValue } from "../sqlite/index.ts";
import type { Column, Columns, IndexColumn, ValueOf } from "./columns.ts";
import type { Interner } from "./interner.ts";
import { toSqlite } from "./rows.ts";
import { quote, type Statement } from "./sql.ts";
import type { TableDefinition } from "./table.ts";
import { prefixUpperBound } from "./text.ts";

/** A cached column's value as rows hold it and reads take it. */
export type CacheValue = string | number | boolean;

/** A cached row: its cached columns' values (an `opt(...)` column absent when `NULL`). */
export type CachedRow = { readonly [column: string]: unknown };

/** A row's key in a cache: the key itself for a key of one column, else a short text of interned numbers. */
export type RowKey = string | number;

/** An index's `where`: rows whose own columns hold these values (equality only). */
export type IndexWhere = { readonly [column: string]: CacheValue };

/** What a form takes besides its columns. */
export type IndexOptions = {
	/** Only rows whose own cached columns hold these values. */
	readonly where?: IndexWhere;
};

/** An index of the rows sharing the values of `columns` (`byEq`). */
export class ByEq<Cols extends readonly string[] = readonly string[]> {
	readonly kind = "eq";
	readonly columns: Cols;
	readonly where: IndexWhere | undefined;

	constructor(columns: Cols, where: IndexWhere | undefined) {
		this.columns = columns;
		this.where = where;
	}
}

/** An index of the rows under each `/`-ending prefix of a text column, their own value included (`byPrefix`). */
export class ByPrefix<Col extends string = string> {
	readonly kind = "prefix";
	readonly column: Col;
	readonly where: IndexWhere | undefined;

	constructor(column: Col, where: IndexWhere | undefined) {
		this.column = column;
		this.where = where;
	}
}

/** An index declaration: one of the two forms. */
export type IndexForm = ByEq | ByPrefix;

/** The rows sharing the values of `columns` (at least one); with `where`, only rows whose own columns match it. */
export function byEq<const Cols extends readonly string[]>(...columns: Cols): ByEq<Cols>;
export function byEq<const Cols extends readonly string[]>(...args: [...Cols, IndexOptions]): ByEq<Cols>;
export function byEq(...args: readonly (string | IndexOptions)[]): ByEq {
	const last = args.at(-1);
	const options = typeof last === "object" ? last : undefined;
	const columns = (options === undefined ? args : args.slice(0, -1)) as readonly string[];
	return new ByEq(columns, options?.where);
}

/**
 * Each row under every prefix of text column `column` that ends at `/`, its own value included: `pi/a/s/` is in
 * `pi/`, `pi/a/` and `pi/a/s/`. With `where`, only rows whose own columns match it.
 */
export function byPrefix<const Col extends string>(column: Col, options: IndexOptions = {}): ByPrefix<Col> {
	return new ByPrefix(column, options.where);
}

/** The text columns a `byPrefix` may name: non-`opt` `str` ones (an index column). */
export type PrefixColumn<C extends Columns> = { [N in keyof C]: ValueOf<C[N]> extends string ? N : never }[keyof C] &
	IndexColumn<C>;

/** The forms a cache over columns `C` may declare: over index columns of the table. */
export type IndexFormOf<C extends Columns> = ByEq<readonly IndexColumn<C>[]> | ByPrefix<PrefixColumn<C>>;

/** The values an index read of form `F` takes: one per `byEq` column, or a prefix. */
export type IndexValues<C extends Columns, F> = F extends ByEq<infer Cols>
	? { readonly [I in keyof Cols]: Cols[I] extends keyof C ? ValueOf<C[Cols[I]]> : never }
	: F extends ByPrefix
		? readonly [prefix: string]
		: never;

/** An entry's key in an index: the value for one `byEq` column or a prefix, else a short text of the values. */
export type EntryKey = CacheValue;

/** No rows: what a read of an absent entry returns, shared and never written. */
export const NO_ROWS: ReadonlyMap<RowKey, CachedRow> = new Map();

/** The separator a `byPrefix` index files rows at: paths end their parts with it. */
const SEPARATOR = "/";

/**
 * The equality part of an index (a `byEq` form, an ordered index's `by`): its columns and `where`, the entry key a row
 * or a read's values make, and the SQL condition of one entry.
 */
export class EqKey {
	readonly columns: readonly string[];
	readonly where: readonly (readonly [column: string, value: CacheValue])[];
	/** Which columns are `str`: their values enter a composite key by their interned numbers. */
	readonly #text: readonly boolean[];
	readonly #interner: Interner;

	constructor(columns: readonly Column[], where: IndexWhere | undefined, interner: Interner) {
		this.columns = columns.map(({ name }) => name);
		this.where = Object.entries(where ?? {});
		this.#text = columns.map(({ type }) => type === "str");
		this.#interner = interner;
	}

	/** Whether `row` is in the index at all: its own columns match `where`. */
	admits(row: CachedRow): boolean {
		for (const [column, value] of this.where) if (row[column] !== value) return false;
		return true;
	}

	/** The entry key of `row` (it is admitted; its text values interned). */
	ofRow(row: CachedRow): EntryKey {
		const { columns } = this;
		if (columns.length === 1) return row[columns[0]!] as CacheValue;
		let key = "";
		for (let at = 0; at < columns.length; at++) {
			const value = row[columns[at]!] as CacheValue;
			key += `${at === 0 ? "" : "."}${this.#part(at, value)!}`;
		}
		return key;
	}

	/** The entry key of a read's `values`; `undefined` when a text value is held by no row (no entry has it). */
	ofValues(values: readonly CacheValue[]): EntryKey | undefined {
		if (values.length === 1) return values[0];
		let key = "";
		for (let at = 0; at < values.length; at++) {
			const part = this.#part(at, values[at]!);
			if (part === undefined) return undefined;
			key += `${at === 0 ? "" : "."}${part}`;
		}
		return key;
	}

	/** The condition of one entry, `"a" = ? AND "b" = ?` and `where`'s terms, with its parameters appended to `params`. */
	condition(values: readonly CacheValue[], params: SqliteValue[]): string {
		const terms = this.columns.map((column, at) => {
			params.push(toSqlite(values[at]!));
			return `${quote(column)} = ?`;
		});
		return [...terms, ...whereTerms(this.where, params)].join(" AND ");
	}

	/** A composite key's part: a text value's interned number, a number's digits, a boolean's letter. */
	#part(at: number, value: CacheValue): string | undefined {
		if (this.#text[at]) return this.#interner.id(value as string)?.toString(36);
		return typeof value === "boolean" ? (value ? "t" : "f") : String(value);
	}
}

/** `where`'s terms, `"c" = ?` each, with their parameters appended to `params`. */
function whereTerms(where: EqKey["where"], params: SqliteValue[]): string[] {
	return where.map(([column, value]) => {
		params.push(toSqlite(value));
		return `${quote(column)} = ?`;
	});
}

/**
 * One index of a cache: its entries, each every row of one value (complete), kept by `file` and `unfile` as rows
 * change; the table index it mirrors (`mirrors`) and the SQL read of one entry by it (`statement`).
 */
export class CacheIndex {
	readonly name: string;
	readonly form: IndexForm;
	/** The table index its SQL read uses: `"primary key"` or a declared index's name. */
	readonly mirrors: string;
	readonly #eq: EqKey;
	readonly #entries = new Map<EntryKey, Map<RowKey, CachedRow>>();
	readonly #select: string;
	/** Throws once its cache's attempt ended. */
	readonly #live: () => void;

	constructor(name: string, form: IndexForm, mirrors: string, eq: EqKey, select: string, live: () => void) {
		this.name = name;
		this.form = form;
		this.mirrors = mirrors;
		this.#eq = eq;
		this.#select = select;
		this.#live = live;
	}

	/** The adopted rows of the entry of `values` (a read of the index): complete; `NO_ROWS` when none. */
	get(...values: readonly CacheValue[]): ReadonlyMap<RowKey, CachedRow> {
		this.#live();
		return this.rowsAt(this.entryOf(values));
	}

	/** Files `row` (its text values interned) under its entries. */
	file(key: RowKey, row: CachedRow): void {
		if (!this.#eq.admits(row)) return;
		if (this.form.kind === "eq") {
			this.#fileAt(this.#eq.ofRow(row), key, row);
			return;
		}
		for (const entry of prefixesOf(row[this.form.column] as string)) this.#fileAt(entry, key, row);
	}

	/** Unfiles `row` from its entries; an emptied entry goes. */
	unfile(key: RowKey, row: CachedRow): void {
		if (!this.#eq.admits(row)) return;
		if (this.form.kind === "eq") {
			this.#unfileAt(this.#eq.ofRow(row), key);
			return;
		}
		for (const entry of prefixesOf(row[this.form.column] as string)) this.#unfileAt(entry, key);
	}

	/** The entries `row` is filed under (none when `where` leaves it out). */
	entriesOf(row: CachedRow): readonly EntryKey[] {
		if (!this.#eq.admits(row)) return [];
		return this.form.kind === "eq" ? [this.#eq.ofRow(row)] : prefixesOf(row[this.form.column] as string);
	}

	/** The entry key of a read's `values` (`undefined`: no entry can have it). */
	entryOf(values: readonly CacheValue[]): EntryKey | undefined {
		return this.form.kind === "eq" ? this.#eq.ofValues(values) : (values[0] as string);
	}

	/** The rows of entry `entry`, by row key: complete; `NO_ROWS` when none. */
	rowsAt(entry: EntryKey | undefined): ReadonlyMap<RowKey, CachedRow> {
		return entry === undefined ? NO_ROWS : (this.#entries.get(entry) ?? NO_ROWS);
	}

	/** How many entries it has (an empty one is released). */
	get size(): number {
		return this.#entries.size;
	}

	/**
	 * The SQL read of the entry of `values`, by the index it mirrors: an equality (`byEq`), or for a prefix ending at
	 * `/` the range `>= p AND < next(p)` (`next` the prefix with its last code point incremented, code-point order),
	 * and for one that does not its own value alone (no row has it as a `/`-ending prefix).
	 */
	statement(values: readonly CacheValue[]): Statement {
		const params: SqliteValue[] = [];
		if (this.form.kind === "eq")
			return { sql: `${this.#select} WHERE ${this.#eq.condition(values, params)}`, params };
		const range = prefixRange(this.form.column, values[0] as string, params);
		return { sql: `${this.#select} WHERE ${[range, ...whereTerms(this.#eq.where, params)].join(" AND ")}`, params };
	}

	#fileAt(entry: EntryKey, key: RowKey, row: CachedRow): void {
		let rows = this.#entries.get(entry);
		if (rows === undefined) {
			rows = new Map();
			this.#entries.set(entry, rows);
		}
		rows.set(key, row);
	}

	#unfileAt(entry: EntryKey, key: RowKey): void {
		const rows = this.#entries.get(entry)!;
		rows.delete(key);
		if (rows.size === 0) this.#entries.delete(entry);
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
