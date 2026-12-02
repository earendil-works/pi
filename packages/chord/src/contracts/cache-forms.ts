// The forms of a cached table's indexes (ERNDL-1354, design §10 "Cached tables"): declarations over a row's own
// columns, never functions. `byEq(...columns, { where? })` files the rows sharing those values; `byPrefix(column, {
// eq?, where? })` files a row under every prefix of a text column that ends at `/`, its own value included, within
// equal values of the `eq` columns; an ordered index is `{ by: byEq(...), order, direction? }`. A table owner's
// `self.cache` spec declares them over its table's columns, a `cached` member's facts over the row schema; their normal
// forms are what the member check compares and the contract's fingerprint holds.

import type { JsonValue } from "../json.ts";

/** A value a form's `where` compares and a read takes: a string, a number or a boolean. */
export type CacheValue = string | number | boolean;

/** An index's `where`: rows whose own columns hold these values (equality only). */
export type IndexWhere = { readonly [column: string]: CacheValue };

/** What `byEq` takes besides its columns. */
export type IndexOptions = {
	/** Only rows whose own columns hold these values. */
	readonly where?: IndexWhere;
};

/** What `byPrefix` takes besides its column. */
export type PrefixOptions<Eq extends readonly string[] = readonly string[]> = IndexOptions & {
	/** The columns a row's prefixes are filed within: one entry per prefix and their values. */
	readonly eq?: Eq;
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

/**
 * An index of the rows under each `/`-ending prefix of a text column, their own value included, within equal values of
 * the `eq` columns (`byPrefix`).
 */
export class ByPrefix<Col extends string = string, Eq extends readonly string[] = readonly string[]> {
	readonly kind = "prefix";
	readonly column: Col;
	readonly eq: Eq;
	readonly where: IndexWhere | undefined;

	constructor(column: Col, eq: Eq, where: IndexWhere | undefined) {
		this.column = column;
		this.eq = eq;
		this.where = where;
	}
}

/** An index declaration: one of the two forms. */
export type IndexForm = ByEq | ByPrefix;

/** An ordered index's declaration: the entries' `byEq`, the order's columns and its one direction. */
export type OrderedForm<Cols extends readonly string[] = readonly string[]> = {
	readonly by: ByEq<Cols>;
	/** The order's columns, before the key columns not among them (so the order is total). */
	readonly order: readonly string[];
	/** One direction for every column of the order, as SQL indexes have it (`"asc"` by default). */
	readonly direction?: "asc" | "desc";
};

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
 * Each row under every prefix of text column `column` that ends at `/`, its own value included (`pi/a/s/` is in
 * `pi/`, `pi/a/` and `pi/a/s/`), within equal values of `eq`'s columns (none by default). With `where`, only rows whose
 * own columns match it. Read with the prefix, then the `eq` values: `get("pi/team/", "person/ann")`.
 */
export function byPrefix<const Col extends string, const Eq extends readonly string[] = readonly []>(
	column: Col,
	options: PrefixOptions<Eq> = {},
): ByPrefix<Col, Eq> {
	return new ByPrefix(column, (options.eq ?? []) as unknown as Eq, options.where);
}

/** The values a read of index form `F` takes over rows `R`: one per `byEq` column, or a prefix then the `eq` values. */
export type IndexValues<R, F> = F extends ByEq<infer Cols>
	? { readonly [I in keyof Cols]: Cols[I] extends keyof R ? R[Cols[I]] : never }
	: F extends ByPrefix<string, infer Eq>
		? readonly [prefix: string, ...{ readonly [I in keyof Eq]: Eq[I] extends keyof R ? R[Eq[I]] : never }]
		: never;

/** The normal form of index form `form`: its kind, columns and `where`, as plain JSON (`where` sorted by column). */
export function formNormal(form: IndexForm): JsonValue {
	const where = whereNormal(form.where);
	return form.kind === "eq" ? { eq: [...form.columns], where } : { prefix: form.column, eq: [...form.eq], where };
}

/** The normal form of ordered form `form`: its `by`'s, its order and its direction. */
export function orderedNormal(form: OrderedForm): JsonValue {
	return { by: formNormal(form.by), order: [...form.order], direction: form.direction ?? "asc" };
}

/** `where`'s entries sorted by column, as `[column, value]` pairs: an index's, or a cache's own (its rows). */
export function whereNormal(where: IndexWhere | undefined): JsonValue {
	return Object.entries(where ?? {})
		.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
		.map(([column, value]) => [column, value]);
}
