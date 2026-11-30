// Table columns (decisions "Flat columns", "Nullable columns and the `set` form", "Restricted names", "Documents and
// table rows can belong to a host"): the restricted subset of L1's helpers a table's `columns` take (`str int num
// bool`, `opt(...)` of them, `json(...)`, `host(...)`, defaults), their types for rows, keys and column references, and
// the column descriptors and records the store keeps.

import type {
	BooleanSchema,
	IntegerSchema,
	KindShape,
	NumberSchema,
	Schema,
	Static,
	StringSchema,
} from "../contracts/index.ts";
import { isOptional, type Optional } from "../contracts/schema.ts";
import { HostColumn, type HostColumnSchema } from "./host-column.ts";
import { JsonColumn, type JsonColumnSchema } from "./json-column.ts";
import { storedText } from "./text.ts";

/** A schema a table column takes. */
export type ColumnSchema =
	| ScalarSchema
	| JsonColumnSchema<unknown>
	| HostColumnSchema<KindShape>
	| Optional<ScalarSchema | JsonColumnSchema<unknown>>;

type ScalarSchema = StringSchema | IntegerSchema | NumberSchema | BooleanSchema;

/** A table's `columns`: a flat record of column schemas. */
export type Columns = { readonly [name: string]: ColumnSchema };

/** A column's type in the store. */
export type ColumnType = "str" | "int" | "num" | "bool" | "json";

/** The store type of column schema `S` (a `host(...)` column is a `str` one holding address keys). */
export type ColumnTypeOf<S> = S extends Optional<infer I>
	? ColumnTypeOf<I>
	: S extends HostColumnSchema<KindShape>
		? "str"
		: S extends StringSchema
			? "str"
			: S extends IntegerSchema
				? "int"
				: S extends NumberSchema
					? "num"
					: S extends BooleanSchema
						? "bool"
						: "json";

/** The value type of column schema `S` (without `undefined` for an `opt(...)` one). */
export type ValueOf<S> = S extends Optional<infer I> ? ValueOf<I> : S extends Schema ? Static<S> : never;

/** The names of the columns that are not `opt(...)`. */
type RequiredNames<C extends Columns> = { [K in keyof C]: C[K] extends Optional ? never : K }[keyof C];

/** The names of the columns with a declared default. */
type DefaultedNames<C extends Columns> = {
	[K in keyof C]: C[K] extends { readonly default: unknown } ? K : never;
}[keyof C];

/** A row as reads return it: every non-`opt` column, the `opt(...)` ones when not `NULL`. */
export type RowOf<C extends Columns> = { [K in RequiredNames<C>]: ValueOf<C[K]> } & {
	[K in Exclude<keyof C, RequiredNames<C>>]?: ValueOf<C[K]>;
};

/** A row as `put` takes it: as read, the columns with a default may be left out (rule 15). */
export type PutRowOf<C extends Columns> = { [K in Exclude<RequiredNames<C>, DefaultedNames<C>>]: ValueOf<C[K]> } & {
	[K in Exclude<keyof C, Exclude<RequiredNames<C>, DefaultedNames<C>>>]?: ValueOf<C[K]>;
};

/** The columns a key or an `orderBy` may use: non-`opt` `str`, `int` or `host(...)`. */
export type OrderColumn<C extends Columns> = {
	[K in keyof C]: C[K] extends Optional
		? never
		: C[K] extends StringSchema | IntegerSchema | HostColumnSchema<KindShape>
			? K
			: never;
}[keyof C] &
	string;

/** The columns an index may use (ERNDL-1317): those of `OrderColumn`, and non-`opt` `bool` ones. */
export type IndexColumn<C extends Columns> =
	| OrderColumn<C>
	| ({ [K in keyof C]: C[K] extends Optional ? never : C[K] extends BooleanSchema ? K : never }[keyof C] & string);

/**
 * A column of the store: its name, type, nullability and default; a `json(...)` one with its definition; a `host(...)`
 * one is a non-`opt` `str` column with its `host` definition.
 */
export type Column =
	| {
			readonly name: string;
			readonly type: "str" | "int" | "num" | "bool";
			readonly optional: boolean;
			readonly default: string | number | boolean | undefined;
			readonly host?: HostColumn;
	  }
	| { readonly name: string; readonly type: "json"; readonly optional: boolean; readonly json: JsonColumn };

/** A column that is not `json(...)`: a scalar one, a `host(...)` one among them. */
export type ScalarColumn = Exclude<Column, { readonly type: "json" }>;

/** A `host(...)` column: a non-`opt` `str` column with its definition. */
export type HostColumnOf = ScalarColumn & { readonly type: "str"; readonly host: HostColumn };

/** A column as the `table` write records it (slice 6a §5): what a replica needs without the plugin's code. */
export type ColumnRecord = {
	readonly type: ColumnType;
	readonly optional?: true;
	readonly default?: string | number | boolean;
	/** A `json(...)` column's version and schema fingerprint. */
	readonly version?: number;
	readonly fingerprint?: string;
	/** A `host(...)` column's host kind (a `str` column holding its address keys). */
	readonly host?: string;
};

/** The column name rule (decision "Restricted names"). */
export const COLUMN_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * The columns of `columns` in declaration order, checked (declaration policy: JavaScript callers reach it): names
 * `[A-Za-z_][A-Za-z0-9_]*` without two equal ignoring ASCII case, only the helpers' types, no bounds or patterns (a
 * bulk `set` could not keep them), a default of the column's type and not on an `opt(...)` column.
 */
export function describeColumns(columns: Columns, table: string): Column[] {
	const seen = new Set<string>();
	return Object.entries(columns).map(([name, schema]) => {
		checkColumnName(name, table);
		const folded = name.toLowerCase();
		if (seen.has(folded)) throw new Error(`${table}: column "${name}" differs from another only in case`);
		seen.add(folded);
		return describeColumn(name, schema, `${table}: column "${name}"`);
	});
}

/** Throws unless `name` follows the column name rule (declaration policy); `what` names the table or the edit. */
export function checkColumnName(name: string, what: string): void {
	if (!COLUMN_NAME.test(name)) throw new Error(`${what}: column "${name}": expected [A-Za-z_][A-Za-z0-9_]*`);
}

const SCALAR_TYPES: { readonly [type: string]: "str" | "int" | "num" | "bool" } = {
	string: "str",
	integer: "int",
	number: "num",
	boolean: "bool",
};

function describeColumn(name: string, column: ColumnSchema, what: string): Column {
	const optional = isOptional(column);
	// Declaration policy: a JavaScript caller may pass any schema, so its fields are read as unknown data.
	const fields = (optional ? column.schema : column) as { readonly [key: string]: unknown };
	const json = fields.json;
	if (json instanceof JsonColumn) return { name, type: "json", optional, json };
	const host = fields.host;
	if (host instanceof HostColumn) {
		if (optional) throw new Error(`${what}: a host(...) column is not opt(...)`);
		return { name, type: "str", optional, default: undefined, host };
	}
	const type = SCALAR_TYPES[String(fields.type)];
	if (type === undefined) throw new Error(`${what}: expected str(), int(), num(), bool(), opt(...) or json(...)`);
	for (const key of Object.keys(fields)) {
		if (key !== "type" && key !== "default") throw new Error(`${what}: "${key}" is not supported in a table column`);
	}
	const value = fields.default;
	if (value !== undefined) {
		if (optional) throw new Error(`${what}: an opt(...) column has no default`);
		checkDefault(type, value, what);
	}
	return { name, type, optional, default: value as string | number | boolean | undefined };
}

function checkDefault(type: "str" | "int" | "num" | "bool", value: unknown, what: string): void {
	const valid =
		type === "str"
			? typeof value === "string" && storedText(value, what) === value
			: type === "int"
				? Number.isSafeInteger(value)
				: type === "num"
					? typeof value === "number" && Number.isFinite(value)
					: typeof value === "boolean";
	if (!valid) throw new Error(`${what}: the default ${JSON.stringify(value)} is not a ${type} value`);
}

/** The record of `column` in the `table` write. */
export function columnRecord(column: Column): ColumnRecord {
	const optional = column.optional ? { optional: true as const } : {};
	if (column.type === "json") {
		return { type: "json", ...optional, version: column.json.version, fingerprint: column.json.fingerprint };
	}
	if (column.host !== undefined) return { type: "str", host: column.host.kind.kind };
	return { type: column.type, ...optional, ...(column.default === undefined ? {} : { default: column.default }) };
}
