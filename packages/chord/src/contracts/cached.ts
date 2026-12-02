// `cached` members (ERNDL-1354, design §5 and §10 "Cached tables"): a local contract's member through which other
// objects on the host read the owner's cached tables. `cachedFacts({ links: { row, key, where?, indexes?, ordered? }
// })` declares a record of named caches: each cache's row schema, its key, the condition on its table's columns its
// rows hold (`where`, ERNDL-1390) and the indexes and ordered indexes readers may read, as the owner's own forms
// (`cache-forms.ts`); `cached(facts)` makes it a member. The owner implements it with its `self.cache` handles by name
// (checked: the rows, the key, the `where` and every declared form; the owner may keep more indexes of its own); a
// holder's reference has a read handle per cache, with no reads of its own: a step check's `read` reads it.

import type { JsonValue } from "../json.ts";
import {
	ByEq,
	ByPrefix,
	formNormal,
	type IndexForm,
	type IndexWhere,
	type OrderedForm,
	orderedNormal,
	whereNormal,
} from "./cache-forms.ts";
import type { Schema, Static } from "./schema.ts";
import { type Snapshot, snapshotSchema } from "./snapshot.ts";

/**
 * One cache as a contract declares it: its rows' schema (an `obj(...)`), its key, the rows it keeps (`where`) and the
 * forms readers may read.
 */
export type FactDeclaration = {
	readonly row: Schema;
	readonly key: readonly string[];
	/** The condition on the table's own columns the cache's rows hold (the owner's cache `where`). */
	readonly where?: IndexWhere;
	readonly indexes?: { readonly [name: string]: IndexForm };
	readonly ordered?: { readonly [name: string]: OrderedForm };
};

/** A record of named caches as a contract declares them. */
export type FactsShape = { readonly [name: string]: FactDeclaration };

/** The fields of rows `R`. */
type Field<R> = keyof R & string;

/** The fields of rows `R` holding text: what a `byPrefix` may name. */
type TextField<R> = { [K in Field<R>]: R[K] extends string ? K : never }[Field<R>];

/** A cache's declaration checked against its rows `R`: its key and its forms over the row's own fields. */
type FactOver<R> = {
	readonly key: readonly Field<R>[];
	readonly indexes?: {
		readonly [name: string]: ByEq<readonly Field<R>[]> | ByPrefix<TextField<R>, readonly Field<R>[]>;
	};
	readonly ordered?: {
		readonly [name: string]: {
			readonly by: ByEq<readonly Field<R>[]>;
			readonly order: readonly Field<R>[];
			readonly direction?: "asc" | "desc";
		};
	};
};

/** A cache as a contract version keeps it: its row snapshot, its key and forms in normal form, its node's normal. */
export type FactData = {
	readonly row: Snapshot;
	readonly key: readonly string[];
	/** Its `where` in normal form (`[column, value]` pairs sorted by column; none: `[]`). */
	readonly where: JsonValue;
	readonly indexes: ReadonlyMap<string, JsonValue>;
	readonly ordered: ReadonlyMap<string, JsonValue>;
	/** `{ row, key, where?, indexes, ordered }` as plain JSON, names sorted: the fingerprint's input. */
	readonly normal: JsonValue;
};

/** A `cached` member as a contract version has it: its caches, by name. */
export type CachedData = ReadonlyMap<string, FactData>;

/** A record of named caches: their declarations, and the data contracts keep of them. */
export class CachedFacts<F extends FactsShape = FactsShape> {
	readonly facts: F;
	readonly data: CachedData;

	constructor(facts: F, data: CachedData) {
		this.facts = facts;
		this.data = data;
	}
}

/**
 * Declares a record of named caches: each with the schema of its rows (an `obj(...)` of the owner's cached columns),
 * its key, the rows it keeps (`where`, as the owner's cache declares it) and the indexes and ordered indexes readers
 * may read (`byEq`, `byPrefix`, as the owner's spec declares them).
 */
export function cachedFacts<const F extends FactsShape>(
	facts: F & { readonly [N in keyof F]: FactOver<Static<F[N]["row"]>> },
): CachedFacts<F> {
	// Declaration policy: JavaScript callers reach these checks.
	if (typeof facts !== "object" || facts === null || Array.isArray(facts)) {
		throw new Error("cachedFacts(facts): expected an object of caches by name");
	}
	const data = new Map(Object.entries(facts).map(([name, fact]) => [name, factData(fact, `cachedFacts.${name}`)]));
	if (data.size === 0) throw new Error("cachedFacts(facts): at least one cache");
	return new CachedFacts(facts, data);
}

/** One cache's data, its declaration checked: an object row schema; key and form columns its required fields. */
function factData(fact: FactDeclaration, path: string): FactData {
	if (typeof fact !== "object" || fact === null)
		throw new Error(`${path}: expected { row, key, where?, indexes?, ordered? }`);
	const row = snapshotSchema(fact.row, `${path}.row`);
	const fields = rowFields(row, path);
	if (!Array.isArray(fact.key) || fact.key.length === 0) throw new Error(`${path}.key: at least one field`);
	for (const field of fact.key) checkField(fields, field, `${path}.key`, KEY_TYPES);
	const where = whereNormal(checkedWhere(fact.where, `${path}.where`));
	const indexes = new Map<string, JsonValue>();
	for (const [name, form] of Object.entries(fact.indexes ?? {})) {
		checkForm(fields, form, `${path}.indexes.${name}`);
		indexes.set(name, formNormal(form));
	}
	const ordered = new Map<string, JsonValue>();
	for (const [name, form] of Object.entries(fact.ordered ?? {})) {
		const at = `${path}.ordered.${name}`;
		if (!(form.by instanceof ByEq)) throw new Error(`${at}: expected by: byEq(...)`);
		checkForm(fields, form.by, `${at}.by`);
		for (const field of form.order) checkField(fields, field, `${at}.order`, INDEX_TYPES);
		ordered.set(name, orderedNormal(form));
	}
	const sorted = (map: ReadonlyMap<string, JsonValue>) =>
		Object.fromEntries([...map].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
	// A cache without a `where` keeps its normal form, so the fingerprints of facts declared before it stay.
	const normal: JsonValue = {
		row: row.normal,
		key: [...fact.key],
		...(fact.where === undefined ? {} : { where }),
		indexes: sorted(indexes),
		ordered: sorted(ordered),
	};
	return { row, key: [...fact.key], where, indexes, ordered, normal };
}

/** The JSON types a key field may have: a cache's key columns are `str` or `int`. */
const KEY_TYPES: ReadonlySet<string> = new Set(["string", "integer"]);

/** The JSON types an index field may have: a cache's index columns are `str`, `int` or `bool`. */
const INDEX_TYPES: ReadonlySet<string> = new Set(["string", "integer", "boolean"]);

/** The required fields of an object row schema's normal form, with their JSON types. */
function rowFields(row: Snapshot, path: string): ReadonlyMap<string, string | undefined> {
	// A snapshot's normal form is an object of keywords; an object schema's lists its properties.
	const normal = row.normal as { readonly type?: unknown; readonly properties?: unknown; readonly required?: unknown };
	if (normal.type !== "object" || typeof normal.properties !== "object" || normal.properties === null) {
		throw new Error(`${path}.row: expected an obj(...) of the cache's columns`);
	}
	const required = new Set(Array.isArray(normal.required) ? (normal.required as string[]) : []);
	const properties = normal.properties as { readonly [field: string]: { readonly type?: unknown } };
	return new Map(
		Object.entries(properties)
			.filter(([field]) => required.has(field))
			.map(([field, schema]) => [field, typeof schema.type === "string" ? schema.type : undefined]),
	);
}

/** Checks `field` as a required field of one of `types`. */
function checkField(
	fields: ReadonlyMap<string, string | undefined>,
	field: string,
	path: string,
	types: ReadonlySet<string>,
): void {
	if (!fields.has(field)) throw new Error(`${path}: "${field}" is no required field of the row`);
	const type = fields.get(field);
	if (type === undefined || !types.has(type))
		throw new Error(`${path}: "${field}" is not of ${[...types].join(", ")}`);
}

/**
 * A facts' `where`, checked: names and scalar values. Its columns are the table's, which a record need not hold, so
 * they are not checked against the row's fields; the owner's cache is checked against its table, and the member check
 * compares the two.
 */
function checkedWhere(where: unknown, path: string): IndexWhere | undefined {
	if (where === undefined) return undefined;
	if (typeof where !== "object" || where === null || Array.isArray(where)) {
		throw new Error(`${path}: expected an object of column values`);
	}
	const entries = Object.entries(where);
	if (entries.length === 0) throw new Error(`${path}: at least one column`);
	for (const [column, value] of entries) {
		const scalar = typeof value === "string" || typeof value === "boolean" || Number.isSafeInteger(value);
		if (!scalar) throw new Error(`${path}: "${column}" holds no string, integer or boolean`);
	}
	return where as IndexWhere;
}

/** Checks an index form over the row's fields. */
function checkForm(fields: ReadonlyMap<string, string | undefined>, form: IndexForm, path: string): void {
	if (form instanceof ByEq) {
		if (form.columns.length === 0) throw new Error(`${path}: byEq needs a field`);
		for (const field of form.columns) checkField(fields, field, path, INDEX_TYPES);
	} else if (form instanceof ByPrefix) {
		checkField(fields, form.column, path, TEXT_TYPE);
		for (const field of form.eq) checkField(fields, field, `${path}.eq`, INDEX_TYPES);
	} else throw new Error(`${path}: expected byEq(...) or byPrefix(...)`);
}

/** The JSON type a `byPrefix` field has. */
const TEXT_TYPE: ReadonlySet<string> = new Set(["string"]);

/** A `cached` member's declaration: the record of caches it reads. */
export class CachedMember<F extends FactsShape = FactsShape> {
	readonly facts: CachedFacts<F>;

	constructor(facts: CachedFacts<F>) {
		this.facts = facts;
	}
}

/** Declares a `cached` member of a `local` contract: the owner's caches of `facts`, read by holders on the host. */
export function cached<F extends FactsShape>(facts: CachedFacts<F>): CachedMember<F> {
	if (!(facts instanceof CachedFacts)) throw new Error("cached(facts): expected cachedFacts(...)");
	return new CachedMember(facts);
}

/** A cache of rows `R`: what an owner's `self.cache` handle is to a `cached` member. */
export interface CachedRowsOf<R> {
	/** Type only: its rows. */
	readonly "~row"?: R;
}

/** One cache of a `cached` member as a contract declares it (`D`): an owner's handle, or a holder's read handle. */
export interface CachedFact<D extends FactDeclaration> extends CachedRowsOf<Static<D["row"]>> {
	/** Type only: its declaration, which a step check's `read` types its reads by. */
	readonly "~fact"?: D;
}

/** What implements a `cached` member of facts `F`, and what a reference has of it: a cache per name. */
export type CachedFactsOf<F extends FactsShape> = { readonly [N in keyof F]: CachedFact<F[N]> };
