// Schema helpers: Chord's short constructors over pi-schema's builders (plain JSON Schema, typed with the values they
// accept), and method, keyed member and event member declarations. The helpers keep the shapes contracts were
// fingerprinted with: literals carry their `type`, `oneOf` is a union of literals, `map` a pattern-property record.

import {
	arr as arrSchema,
	bool as boolSchema,
	bytes as bytesSchema,
	int as intSchema,
	nul as nulSchema,
	num as numSchema,
	Optional,
	obj as objSchema,
	type Properties,
	type Schema,
	type Static,
	type StaticObject,
	str as strSchema,
	union as unionSchema,
	unknown as unknownSchema,
} from "@earendil-works/pi-schema";

export { Optional, opt, type Schema, type Static } from "@earendil-works/pi-schema";

import type { HostKind, KindShape } from "./host-kind.ts";
import type { Params } from "./params.ts";

/** Bounds of a string length, a number or an array length. */
export type Bounds = { readonly min?: number; readonly max?: number };

/** A declared default value: a table column with one may be left out of a `put` (slice 6a §5). */
export type Defaulted<T> = { readonly default: T };

// Interfaces, not intersections: declarations of apps' exported contracts and tables name them (an intersection with
// `Schema<T>` would print pi-schema's private brand, which declaration files cannot name).

// A brand's names are keys of one tag record, so brands stack: `Brand<string, "workspace"> & Brand<string, "session">`
// holds both names (a single-name field would make that intersection `never`).
declare const TAGS: unique symbol;

/**
 * `B` told apart by name `N` in the types only (`str<WorkspaceId>()`): the JSON, the check and the fingerprint are
 * `B`'s, and nothing exists at run time. A brand intersected with another is both (a sub-brand).
 */
export type Brand<B extends string | number, N extends string> = B & { readonly [TAGS]: { readonly [K in N]: true } };

/** A string schema (`str()`; `str<T>()` for a brand `T`), told apart from the other scalars by its `type`. */
export interface StringSchema<T extends string = string> extends Schema<T> {
	readonly type: "string";
}

/** A number schema (`num()`; `num<T>()` for a brand `T`). */
export interface NumberSchema<T extends number = number> extends Schema<T> {
	readonly type: "number";
}

/** An integer schema (`int()`; `int<T>()` for a brand `T`). */
export interface IntegerSchema<T extends number = number> extends Schema<T> {
	readonly type: "integer";
}

/** A boolean schema (`bool()`). */
export interface BooleanSchema extends Schema<boolean> {
	readonly type: "boolean";
}

/** The `null` schema (`nul()`): also the omitted side of a method. */
export interface NullSchema extends Schema<null> {
	readonly type: "null";
}

/** A union of literals (`oneOf(...)`). */
export interface LiteralsSchema<V extends Literal> extends Schema<V> {
	readonly anyOf: readonly Schema<V>[];
}

/** A string, with optional length bounds, pattern and default; `str<T>()` types its values as brand `T`. */
export function str(
	options: Bounds & { readonly pattern?: string; readonly default: string },
): StringSchema & Defaulted<string>;
export function str(options?: Bounds & { readonly pattern?: string }): StringSchema;
export function str<T extends Brand<string, string>>(
	options: Bounds & { readonly pattern?: string; readonly default: string },
): StringSchema<T> & Defaulted<string>;
export function str<T extends Brand<string, string>>(options?: Bounds & { readonly pattern?: string }): StringSchema<T>;
export function str(options: Bounds & { readonly pattern?: string; readonly default?: string } = {}): StringSchema {
	const pattern = options.pattern === undefined ? {} : { pattern: options.pattern };
	return strSchema({
		...limits(options, "minLength", "maxLength"),
		...pattern,
		...defaultOf(options),
	}) as StringSchema;
}

/** A finite number within optional bounds, with an optional default; `num<T>()` types its values as brand `T`. */
export function num(options: Bounds & { readonly default: number }): NumberSchema & Defaulted<number>;
export function num(options?: Bounds): NumberSchema;
export function num<T extends Brand<number, string>>(
	options: Bounds & { readonly default: number },
): NumberSchema<T> & Defaulted<number>;
export function num<T extends Brand<number, string>>(options?: Bounds): NumberSchema<T>;
export function num(options: Bounds & { readonly default?: number } = {}): NumberSchema {
	return numSchema({ ...limits(options, "minimum", "maximum"), ...defaultOf(options) }) as NumberSchema;
}

/** An integer within optional bounds, with an optional default; `int<T>()` types its values as brand `T`. */
export function int(options: Bounds & { readonly default: number }): IntegerSchema & Defaulted<number>;
export function int(options?: Bounds): IntegerSchema;
export function int<T extends Brand<number, string>>(
	options: Bounds & { readonly default: number },
): IntegerSchema<T> & Defaulted<number>;
export function int<T extends Brand<number, string>>(options?: Bounds): IntegerSchema<T>;
export function int(options: Bounds & { readonly default?: number } = {}): IntegerSchema {
	return intSchema({ ...limits(options, "minimum", "maximum"), ...defaultOf(options) }) as IntegerSchema;
}

/** A boolean, with an optional default. */
export function bool(options: { readonly default: boolean }): BooleanSchema & Defaulted<boolean>;
export function bool(options?: Record<never, never>): BooleanSchema;
export function bool(options: { readonly default?: boolean } = {}): BooleanSchema {
	return boolSchema(defaultOf(options)) as BooleanSchema;
}

/** The `default` keyword of `options`, left out when absent (snapshots refuse `undefined`). */
function defaultOf<T extends string | number | boolean>(options: { readonly default?: T }): { default?: T } {
	return options.default === undefined ? {} : { default: options.default };
}

/** `null`; also the omitted side of a method. */
export function nul(): NullSchema {
	// The builder's `type: "null"`, typed as such.
	return nulSchema() as NullSchema;
}

/** Exactly the given value, with its JSON type (`{ type: "string", const: "a" }`). */
export function lit<const V extends Literal>(value: V): Schema<V> {
	return { type: typeof value, const: value };
}

/** A value `lit(...)` and `oneOf(...)` take. */
export type Literal = string | number | boolean;

/** One of the given literals: a union of `lit(...)` schemas, in order. */
export function oneOf<const V extends Literal[]>(...values: V): LiteralsSchema<V[number]> {
	return { anyOf: values.map((value) => lit(value)) };
}

/** Any of the given schemas. */
export function union<const S extends readonly Schema[]>(schemas: S): Schema<Static<S[number]>> {
	return unionSchema(schemas);
}

/** A closed object: unknown fields are refused; `opt(...)` marks an optional field. */
export function obj<const P extends Properties>(properties: P): Schema<StaticObject<P>> {
	return objSchema(properties);
}

/** An array, with optional length bounds. */
export function arr<T>(items: Schema<T>, options: Bounds = {}): Schema<T[]> {
	return arrSchema(items, limits(options, "minItems", "maxItems"));
}

/** A string-keyed record: one pattern property matching every key. */
export function map<T>(value: Schema<T>): Schema<Record<string, T>> {
	return { type: "object", patternProperties: { "^.*$": value } };
}

/** Any value. */
export function unknown(): Schema<unknown> {
	return unknownSchema();
}

/**
 * A `Uint8Array` leaf, checked by `instanceof` and length, never enumerated: `{ type: "bytes", minLength?, maxLength? }`
 * (pi-schema's extension of JSON Schema for values that never pass through JSON).
 */
export function bytes(options: Bounds = {}): Schema<Uint8Array> {
	return bytesSchema(limits(options, "minLength", "maxLength"));
}

/** Builder options for the given bounds; an absent bound is left out, since snapshots refuse `undefined`. */
function limits(options: Bounds, min: string, max: string): { [keyword: string]: number } {
	const result: { [keyword: string]: number } = {};
	if (options.min !== undefined) result[min] = options.min;
	if (options.max !== undefined) result[max] = options.max;
	return result;
}

/** Whether a declared object field is `opt(...)`. */
export function isOptional(value: unknown): value is Optional {
	return value instanceof Optional;
}

/** A method declaration: its argument and result schemas; an omitted side is `null` on the wire. */
export class Method<A extends Schema = Schema, R extends Schema = Schema> {
	readonly args: A;
	readonly result: R;

	constructor(args: A, result: R) {
		this.args = args;
		this.result = result;
	}
}

/**
 * A keyed state member's declaration (slice 6a §12): documents of `schema` by string key, or by address of host kind
 * `key` (decision "Documents and table rows can belong to a host"); only in `local` contracts.
 */
export class KeyedMember<S extends Schema = Schema, K extends KindShape | undefined = KindShape | undefined> {
	readonly schema: S;
	readonly key: K;

	constructor(schema: S, key: K) {
		this.schema = schema;
		this.key = key;
	}
}

/** The argument schemas of a `queries` member's named queries, by query name. */
export type QueryArguments = { readonly [query: string]: Schema };

/**
 * A `queries` member's declaration (slice 14 §3.1): named queries over one of the object's tables, each with the
 * schema of its arguments, whose rows are values of `item`; only in `local` contracts.
 */
export class QueriesMember<I extends Schema = Schema, A extends QueryArguments = QueryArguments> {
	readonly item: I;
	readonly args: A;

	constructor(item: I, args: A) {
		this.item = item;
		this.args = args;
	}
}

/**
 * Declares a `queries` member of a `local` contract: the named queries other objects on the host may read, each
 * with its argument schema (part of the fingerprint). The handle of `self.queries(...)` implements it.
 */
export function queries<I extends Schema, const A extends QueryArguments>(item: I, args: A): QueriesMember<I, A> {
	return new QueriesMember(item, args);
}

/**
 * Declares a keyed state member of a `local` contract: documents of `schema` by string key, or with `key` (a host kind)
 * by address of that kind (a host-keyed document handle implements it), each watchable.
 */
export function keyed<S extends Schema>(schema: S): KeyedMember<S, undefined>;
export function keyed<S extends Schema, N extends string, P extends Params>(
	schema: S,
	key: HostKind<N, P>,
): KeyedMember<S, HostKind<N, P>>;
export function keyed(schema: Schema, key?: KindShape): KeyedMember {
	return new KeyedMember(schema, key);
}

/**
 * An event member's declaration in a `local` contract's flat members (decision "Events: fire-and-forget members"): the
 * schema of the JSON values its object emits.
 */
export class EventDeclaration<S extends Schema = Schema> {
	readonly schema: S;

	constructor(schema: S) {
		this.schema = schema;
	}
}

/**
 * Declares an event member of a `local` contract, as `keyed(schema)` marks a keyed member: JSON values of `schema` the
 * object emits, delivered once to the references bound to it, never kept (a remote contract lists them under its
 * `events`).
 */
export function event<S extends Schema>(schema: S): EventDeclaration<S> {
	return new EventDeclaration(schema);
}

/**
 * A followed state member's declaration (ERNDL-1242; decisions 138, 141): a state schema whose member has a value, and
 * runs the reads behind it, only while some holder follows it (a watch, `self.on`, a hold that follows it, a derive
 * someone follows). Made by `listOf(Row)` and `whileFollowed(schema)`; only a state member takes it.
 */
export class Followed<S extends Schema = Schema> {
	readonly schema: S;
	/** Tells it apart from the other declarations that wrap a schema (`keyed(...)`, `event(...)`) in the types. */
	readonly followed = true;

	constructor(schema: S) {
		this.schema = schema;
	}
}

/**
 * Marks a state member followed (decision 141): its value exists on a holder only while something follows it there,
 * and the reads its implementation declares run only then; for members costly to keep live. `listOf(Row)` implies it.
 */
export function whileFollowed<S extends Schema>(schema: S): Followed<S> {
	return new Followed(schema);
}

/** A list member's value: the rows its holder loaded, and whether rows may follow them (design §11, "Lists"). */
export type ListOf<T> = { rows: T[]; moreAfter: boolean };

/**
 * Declares a list member (decision 138): its value is `{ rows, moreAfter }` of `row`, and it is followed
 * (`whileFollowed`). A `self.list` value may back only a followed member.
 */
export function listOf<T>(row: Schema<T>): Followed<Schema<ListOf<T>>> {
	return new Followed(obj({ rows: arr(row), moreAfter: bool() }) as Schema<ListOf<T>>);
}

/** A state member's schema without its `listOf`/`whileFollowed` mark. */
export type StateSchemaOf<T> = T extends Followed<infer S> ? S : T;

/** Declares a method: `method()`, `method(args)`, `method(args, result)` or `method(undefined, result)`. */
export function method(): Method<NullSchema, NullSchema>;
export function method<A extends Schema>(args: A): Method<A, NullSchema>;
export function method<R extends Schema>(args: undefined, result: R): Method<NullSchema, R>;
export function method<A extends Schema, R extends Schema>(args: A, result: R): Method<A, R>;
export function method(args?: Schema, result?: Schema): Method {
	return new Method(args ?? nul(), result ?? nul());
}
