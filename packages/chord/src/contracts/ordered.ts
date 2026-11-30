// Ordered members (ERNDL-1317, D231, D232): `ordered(Row, { key, order, direction })` declares a local contract's
// member whose implementation keeps every row in a declared, total order in memory (`self.ordered`), read by lists
// (`self.list(name, ref.rows, { first })`). The declaration checks the row's key and order fields, makes the effective
// order (the order, then the key fields not in it) and compares rows by it, for Chord's windows and its providers alike.

import type { JsonValue } from "../json.ts";
import type { Schema, Static } from "./schema.ts";
import { type Snapshot, snapshotSchema } from "./snapshot.ts";

/** What `ordered` takes besides the row schema. */
export type OrderedOptions<Row> = {
	/** The fields that tell rows apart (at least one): a row's identity, kept by a change in place. */
	readonly key: readonly (keyof Row & string)[];
	/** The fields the rows are sorted by, before the key fields not among them. None: by the key alone. */
	readonly order?: readonly (keyof Row & string)[];
	/** One direction for every field of the order, as a query's (`"asc"` by default). */
	readonly direction?: "asc" | "desc";
};

/** A value an order field holds: a string, a number or a boolean. */
export type OrderValue = string | number | boolean;

/** Where a list over an ordered member ends: its end row's values of the effective order, in order. */
export type OrderedEnd = readonly OrderValue[];

/**
 * An ordered member as a contract version has it: the rows' schema, the key, the effective order (the declared order,
 * then the key fields not in it: total, so a position is one row) and its direction.
 */
export type OrderedData = {
	readonly item: Snapshot;
	readonly key: readonly string[];
	readonly order: readonly string[];
	readonly direction: "asc" | "desc";
};

/**
 * An ordered member's declaration: its rows' schema and order, and the comparison Chord sorts by, which a provider
 * sorts its rows with.
 */
export class OrderedMember<S extends Schema = Schema> {
	readonly schema: S;
	/** The member as contracts keep it (`OrderedData`). */
	readonly data: OrderedData;

	constructor(schema: S, data: OrderedData) {
		this.schema = schema;
		this.data = data;
	}

	/** Negative when `a` sorts before `b`, positive after, 0 for one position (rows of one key). */
	compare(a: Static<S>, b: Static<S>): number {
		return compareRows(this.data, a as RowFields, b as RowFields);
	}
}

/**
 * Declares an ordered member of a `local` contract (D231): rows of `row` (an `obj(...)`) kept in the order of `order`
 * then `key` (required fields of `str()`, `int()`, `num()`, `bool()` or `oneOf(...)`), `direction` for all of them.
 * Strings compare by UTF-16 code unit, numbers by value, `false` before `true`. Its implementation is `self.ordered`.
 */
export function ordered<S extends Schema>(row: S, options: OrderedOptions<Static<S>>): OrderedMember<S> {
	// Declaration policy: JavaScript callers reach every check below.
	const item = snapshotSchema(row, "ordered(row)");
	const fields = orderFields(item);
	const key = checkedFields(options.key, fields, "key");
	if (key.length === 0) throw new Error("ordered(row, { key }): at least one key field");
	const declared = options.order === undefined ? [] : checkedFields(options.order, fields, "order");
	const direction = options.direction ?? "asc";
	if (direction !== "asc" && direction !== "desc") {
		throw new Error(`ordered(row, { direction }): "asc" or "desc", not ${JSON.stringify(direction)}`);
	}
	const order = [...declared, ...key.filter((field) => !declared.includes(field))];
	return new OrderedMember(row, { item, key, order, direction });
}

/** A row as the comparisons read it: its order and key fields hold scalars (the declaration checked them). */
export type RowFields = { readonly [field: string]: unknown };

/** Compares two rows of `data` by its effective order. */
export function compareRows(data: OrderedData, a: RowFields, b: RowFields): number {
	const { order } = data;
	for (let at = 0; at < order.length; at++) {
		const field = order[at]!;
		const compared = compareValues(a[field] as OrderValue, b[field] as OrderValue);
		if (compared !== 0) return data.direction === "asc" ? compared : -compared;
	}
	return 0;
}

/** Compares a row of `data` with an end (`OrderedEnd`): negative when the row sorts before it, 0 at it. */
export function compareToEnd(data: OrderedData, row: RowFields, end: OrderedEnd): number {
	const { order } = data;
	for (let at = 0; at < order.length; at++) {
		const compared = compareValues(row[order[at]!] as OrderValue, end[at]!);
		if (compared !== 0) return data.direction === "asc" ? compared : -compared;
	}
	return 0;
}

/** The end a row of `data` makes: its values of the effective order. */
export function endOf(data: OrderedData, row: RowFields): OrderedEnd {
	return data.order.map((field) => row[field] as OrderValue);
}

/** Whether two rows of `data` have one key. */
export function sameKey(data: OrderedData, a: RowFields, b: RowFields): boolean {
	const { key } = data;
	for (let at = 0; at < key.length; at++) if (a[key[at]!] !== b[key[at]!]) return false;
	return true;
}

/**
 * A row's key as one value, for a `Map`: the field itself for a key of one field, else its values' JSON (made once per
 * row a splice holds; a key of several fields has no other single value).
 */
export function keyOf(data: OrderedData, row: RowFields): unknown {
	const { key } = data;
	return key.length === 1 ? row[key[0]!] : JSON.stringify(key.map((field) => row[field] as JsonValue));
}

/** Whether two ordered members have one effective order and direction: an end of one is a position of the other. */
export function sameOrder(a: OrderedData, b: OrderedData): boolean {
	return (
		a.direction === b.direction &&
		a.order.length === b.order.length &&
		a.order.every((field, at) => b.order[at] === field)
	);
}

/** Two scalars of one field: strings by code unit, numbers by value, `false` before `true`. */
function compareValues(a: OrderValue, b: OrderValue): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

/** The fields of a row schema that may order and key its rows: required scalars (`OrderField` types). */
function orderFields(item: Snapshot): ReadonlySet<string> {
	// A schema's normal form is an object of keywords.
	const normal = item.normal as {
		readonly type?: unknown;
		readonly properties?: { readonly [field: string]: unknown };
		readonly required?: readonly string[];
	};
	if (normal.type !== "object" || normal.properties === undefined) {
		throw new Error("ordered(row): the row is an obj(...)");
	}
	const required = new Set(normal.required ?? []);
	const fields = new Set<string>();
	for (const [field, schema] of Object.entries(normal.properties)) {
		if (required.has(field) && isScalar(schema)) fields.add(field);
	}
	return fields;
}

/**
 * Whether a field's normal schema holds one kind of scalar: a string, integer, number or boolean, or literals of one
 * type (values of two types do not compare).
 */
function isScalar(schema: unknown): boolean {
	const node = schema as { readonly type?: unknown; readonly anyOf?: readonly unknown[] };
	if (typeof node.type === "string") return SCALAR_TYPES.has(node.type);
	// `oneOf(...)`: a union of literals.
	const literals = node.anyOf;
	if (!Array.isArray(literals) || literals.length === 0) return false;
	const type = literalType(literals[0]);
	return type !== undefined && literals.every((each) => literalType(each) === type);
}

/** A literal schema's type (`lit(...)`), `undefined` for anything else. */
function literalType(schema: unknown): string | undefined {
	const node = schema as { readonly type?: unknown; readonly const?: unknown };
	if (typeof node.type !== "string" || !SCALAR_TYPES.has(node.type) || node.const === undefined) return undefined;
	return node.type;
}

const SCALAR_TYPES: ReadonlySet<string> = new Set(["string", "integer", "number", "boolean"]);

/** `names` checked as `what` fields of a row with order fields `fields`: a list of such fields, each once. */
function checkedFields(names: unknown, fields: ReadonlySet<string>, what: string): readonly string[] {
	if (!Array.isArray(names) || names.some((name) => typeof name !== "string")) {
		throw new Error(`ordered(row, { ${what} }): a list of field names`);
	}
	const seen = new Set<string>();
	for (const name of names as string[]) {
		if (seen.has(name)) throw new Error(`ordered(row, { ${what} }): "${name}" is named twice`);
		seen.add(name);
		if (!fields.has(name)) {
			throw new Error(
				`ordered(row, { ${what} }): "${name}" is no required str(), int(), num(), bool() or oneOf(...) field of the row`,
			);
		}
	}
	return [...(names as string[])];
}
