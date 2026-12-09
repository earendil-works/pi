// Table definitions (slice 6a §5, §9; decisions "Flat columns", "Restricted names", "Index definitions are recorded"):
// `defineTable(name, { version, columns, key, indexes? })`, checked and materialized once at declaration: its columns,
// its key, its indexes, its fingerprint and the compiled row codec its writes and reads use. A version `evolveTable`
// appends links to the one before it and to the migration between them.

import type { Address, KindShape } from "../contracts/index.ts";
import { checkName, hash64 } from "../contracts/internal.ts";
import { type ColumnSet, checkExposes } from "./column-set.ts";
import {
	type Column,
	type ColumnRecord,
	type Columns,
	columnRecord,
	describeColumns,
	type HostColumnOf,
	type IndexColumn,
	type OrderColumn,
	type ValueOf,
} from "./columns.ts";
import { type ColumnRef, columnRefs } from "./expression.ts";
import type { HostColumnSchema } from "./host-column.ts";
import { RowCodec } from "./rows.ts";
import type { Migration } from "./table-history.ts";

/** What `defineTable` takes. */
export type TableOptions<C extends Columns, K extends readonly OrderColumn<C>[], V extends number = number> = {
	/** The table's version: a positive integer, raised by every change (`evolveTable`). */
	readonly version: V;
	readonly columns: C;
	/** The primary key's columns, non-`opt` `str` or `int` ones. */
	readonly key: K;
	/** Secondary indexes by name (`[a-z0-9_]+`), of non-`opt` `str`, `int` or `bool` columns; each ends with the key. */
	readonly indexes?: { readonly [name: string]: readonly IndexColumn<C>[] };
	/** The column set other plugins read this table through (slice 14 §5): its columns spread into `columns`. */
	readonly exposes?: ColumnSet;
};

/**
 * The key of a row of a table with columns `C` and key `K`: an object with exactly the key columns, each typed as its
 * column (a brand kept), so a swapped or plain value where a branded key column belongs is a type error.
 */
export type KeyOf<C extends Columns, K extends readonly string[]> = {
	readonly [P in K[number]]: P extends keyof C
		? C[P] extends HostColumnSchema<infer H extends KindShape>
			? Address<H>
			: ValueOf<C[P]>
		: never;
};

/**
 * Declares a table: a base version written in full, the first of its history. Later versions come from
 * `evolveTable`; a new base starts a new history.
 */
export function defineTable<C extends Columns, const K extends readonly OrderColumn<C>[], const V extends number>(
	name: string,
	options: TableOptions<C, K, V>,
): TableDefinition<C, K, V> {
	return new TableDefinition(name, options);
}

/** The table form's version: the fingerprints of table definitions are persisted, so their input is versioned. */
export const TABLE_FORM_VERSION = 1;

/** The index name rule. */
export const INDEX_NAME = /^[a-z0-9_]+$/;

/** The name of the index a table's `host(...)` column gets (unless the key starts with it). */
export const HOST_INDEX = "host";

/** How a version came about: the version before it and the migration from there, for one `evolveTable`. */
export type Evolution = { readonly previous: TableDefinition; readonly migration: Migration };

/**
 * A declared table at one version: its columns in declaration order, key, indexes (declared columns; the key is
 * appended when they are rendered), the fingerprint of all of it and the row codec. `C` and `K` type its rows and keys,
 * `V` its version.
 */
export class TableDefinition<
	C extends Columns = Columns,
	K extends readonly string[] = readonly string[],
	V extends number = number,
> {
	readonly name: string;
	readonly version: V;
	/** The column schemas as declared, which `evolveTable` edits into the next version's. */
	readonly schemas: Columns;
	readonly columns: readonly Column[];
	readonly byName: ReadonlyMap<string, Column>;
	readonly key: readonly string[];
	readonly indexes: ReadonlyMap<string, readonly string[]>;
	/** `hash64` of the columns, key and indexes in `TABLE_FORM_VERSION`'s form. */
	readonly fingerprint: string;
	/** The columns as the `table` write records them. */
	readonly record: { readonly [name: string]: ColumnRecord };
	readonly rows: RowCodec;
	/** One reference per column, for the `(t) => …` callbacks of queries and writes. */
	readonly refs: { readonly [column: string]: ColumnRef };
	/** Its `host(...)` column, if it has one: its rows belong to hosts of that column's kind. */
	readonly hostColumn: HostColumnOf | undefined;
	/** The version before this one and the migration from it; `undefined` for a base. */
	readonly evolution: Evolution | undefined;
	/** The column set this version exposes to other plugins, if any (not part of the fingerprint). */
	readonly exposes: ColumnSet | undefined;
	/** Type only: the columns and key. */
	declare readonly "~columns"?: C;
	declare readonly "~key"?: K;

	constructor(name: string, options: TableOptions<C, K & readonly OrderColumn<C>[], V>, evolution?: Evolution) {
		checkName(name, "table");
		const { version, columns, key, indexes = {}, exposes } = options;
		// Declaration policy: JavaScript callers reach these checks.
		if (!Number.isSafeInteger(version) || version < 1)
			throw new Error(`${name}: version ${version} is not a positive integer`);
		this.name = name;
		this.version = version;
		this.schemas = columns;
		this.columns = describeColumns(columns, name);
		this.byName = new Map(this.columns.map((column) => [column.name, column]));
		this.key = orderColumns(this.byName, key, `${name}: the key`);
		if (this.key.length === 0) throw new Error(`${name}: the key has no column`);
		const declared = new Map(
			Object.entries(indexes).map(([index, columns]) => {
				if (!INDEX_NAME.test(index)) throw new Error(`${name}: index "${index}": expected [a-z0-9_]+`);
				return [index, indexColumns(this.byName, columns, `${name}: index "${index}"`)] as const;
			}),
		);
		this.hostColumn = hostColumnOf(this.columns, this.key, declared, name);
		this.indexes = declared;
		this.record = Object.fromEntries(this.columns.map((column) => [column.name, columnRecord(column)]));
		this.fingerprint = tableFingerprint(this.record, this.key, this.indexes);
		this.rows = new RowCodec(this.columns, this.key, name);
		this.refs = columnRefs(this.columns);
		this.evolution = evolution;
		if (exposes !== undefined) checkExposes(this, exposes);
		this.exposes = exposes;
	}

	/** The column `name`; an unknown one throws (`what` names the use). */
	column(name: string, what: string): Column {
		const column = this.byName.get(name);
		if (column === undefined) throw new Error(`${this.name}: ${what}: no column "${name}"`);
		return column;
	}
}

/**
 * The table's `host(...)` column (at most one, declaration policy), its index `host` added to `indexes` unless the key
 * starts with it; a declared index of that name must be exactly that index (an `evolveTable` carries it over so).
 */
function hostColumnOf(
	columns: readonly Column[],
	key: readonly string[],
	indexes: Map<string, readonly string[]>,
	table: string,
): HostColumnOf | undefined {
	const hosts = columns.filter((column): column is HostColumnOf => column.type === "str" && column.host !== undefined);
	if (hosts.length > 1) throw new Error(`${table}: more than one host(...) column`);
	const [column] = hosts;
	const declared = indexes.get(HOST_INDEX);
	const index = column === undefined || key[0] === column.name ? undefined : [column.name];
	if (declared !== undefined && (index === undefined || declared.length !== 1 || declared[0] !== column!.name)) {
		throw new Error(`${table}: index "${HOST_INDEX}" is the host(...) column's own`);
	}
	if (index !== undefined) indexes.set(HOST_INDEX, index);
	return column;
}

/**
 * Checks `names` as key or order columns of a table whose columns are `byName`: existing, non-`opt` `str` or `int`, no
 * column twice (declaration policy: JavaScript callers reach it); `what` names the use in errors.
 */
export function orderColumns(
	byName: ReadonlyMap<string, Column>,
	names: readonly string[],
	what: string,
): readonly string[] {
	return checkedColumns(byName, names, what, KEY_COLUMN_TYPES, "a non-opt str() or int() column");
}

/**
 * Checks `names` as the columns of an index (ERNDL-1317): as `orderColumns`, and non-`opt` `bool` columns too (stored
 * as 0 and 1: an equality on one is as selective as the rows it splits).
 */
export function indexColumns(
	byName: ReadonlyMap<string, Column>,
	names: readonly string[],
	what: string,
): readonly string[] {
	return checkedColumns(byName, names, what, INDEX_COLUMN_TYPES, "a non-opt str(), int() or bool() column");
}

/** The column types of a key and an order: stored scalars that order. The applier checks recorded keys by them too. */
export const KEY_COLUMN_TYPES: ReadonlySet<string> = new Set(["str", "int"]);

/** The column types of an index: a key's, and `bool`. The applier checks recorded indexes by them too. */
export const INDEX_COLUMN_TYPES: ReadonlySet<string> = new Set(["str", "int", "bool"]);

/** `names` checked as columns of `byName` of the `types` given (`allowed` names them in errors), none twice. */
function checkedColumns(
	byName: ReadonlyMap<string, Column>,
	names: readonly string[],
	what: string,
	types: ReadonlySet<string>,
	allowed: string,
): readonly string[] {
	if (!Array.isArray(names)) throw new Error(`${what}: expected an array of column names`);
	if (new Set(names).size !== names.length) throw new Error(`${what}: a column occurs twice`);
	for (const name of names) {
		const column = byName.get(name);
		if (column === undefined) throw new Error(`${what}: no column "${name}"`);
		if (column.optional || !types.has(column.type)) throw new Error(`${what}: column "${name}" is not ${allowed}`);
	}
	return [...names];
}

/** The fingerprint of a table's columns, key and indexes; column and index names sorted (their order is no change). */
export function tableFingerprint(
	columns: { readonly [name: string]: ColumnRecord },
	key: readonly string[],
	indexes: ReadonlyMap<string, readonly string[]>,
): string {
	const value = { columns: sorted(Object.entries(columns)), key, indexes: sorted([...indexes]) };
	return hash64(JSON.stringify({ tableFormVersion: TABLE_FORM_VERSION, value }));
}

function sorted<T>(entries: [string, T][]): { [name: string]: T } {
	return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}
