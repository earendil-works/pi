// Schema snapshots: an app schema as Chord reads it, checked against Chord's vocabulary by one schema-aware walk that
// also produces its normal form (the fingerprint input). The walk runs at the snapshot's first read, not at its
// declaration: a facet declares every contract of the files it imports (its own copies), and binds a few of them.

import type { JsonSchema } from "@earendil-works/pi-schema";
import { isJsonValue, type JsonValue } from "../json.ts";
import { Followed } from "./schema.ts";

/**
 * An app schema (plain data, immutable by convention: never copied), its normal form, and whether it has a `bytes()`
 * leaf (values crossing a link then carry raw byte segments). Its first read of any of them checks the schema: one
 * outside the vocabulary throws an Error naming its path at every read.
 */
export type Snapshot = { readonly schema: JsonSchema; readonly normal: JsonValue; readonly bytes: boolean };

/** Snapshot of a state, result or params schema (see `Snapshot`: checked at its first read). */
export function snapshotSchema(source: unknown, path: string): Snapshot {
	return snapshotOf(source, path, "open");
}

/**
 * Snapshot of a method's arguments: every object schema inside must also be closed (records allowed), checked at its
 * first read.
 */
export function snapshotArguments(source: unknown, path: string): Snapshot {
	return snapshotOf(source, path, "closed");
}

/** Whether object schemas must set `additionalProperties: false`. */
type Objects = "open" | "closed";

/**
 * `source`'s snapshot, one per schema object and rule: a schema is plain data, immutable by convention, and one object
 * is snapshotted again and again (a member every later version carries, an interface's members replayed into each kind
 * implementing it). A boolean schema (or what is no schema) is read at once.
 */
function snapshotOf(source: unknown, path: string, objects: Objects): Snapshot {
	if (typeof source !== "object" || source === null) {
		const { normal, bytes } = walk(source, path, objects, new Set());
		return { schema: source as JsonSchema, normal, bytes };
	}
	const kept = snapshots[objects].get(source);
	if (kept !== undefined) return kept;
	const snapshot = new Unread(source, path, objects);
	snapshots[objects].set(source, snapshot);
	return snapshot;
}

/** The snapshots of app schema objects by their rule, each gone with its schema object. */
const snapshots: Readonly<Record<Objects, WeakMap<object, Snapshot>>> = { open: new WeakMap(), closed: new WeakMap() };

/** A schema's normal form and whether it has a `bytes()` leaf: what its walk gives. */
type Walked = { readonly normal: JsonValue; readonly bytes: boolean };

/** A snapshot whose walk runs at its first read; only a walk that passed is kept (a refused one throws each read). */
class Unread implements Snapshot {
	readonly #source: object;
	readonly #path: string;
	readonly #objects: Objects;
	#walked: Walked | undefined;

	constructor(source: object, path: string, objects: Objects) {
		this.#source = source;
		this.#path = path;
		this.#objects = objects;
	}

	get schema(): JsonSchema {
		this.#walk();
		// The app's schema itself: checked, never copied.
		return this.#source as JsonSchema;
	}

	get normal(): JsonValue {
		return this.#walk().normal;
	}

	get bytes(): boolean {
		return this.#walk().bytes;
	}

	#walk(): Walked {
		this.#walked ??= walk(this.#source, this.#path, this.#objects, new Set());
		return this.#walked;
	}
}

/** Every supported keyword, grouped by how its value is walked. */
const KEYWORD_GROUPS = {
	schema: "additionalProperties additionalItems",
	schemas: "anyOf allOf prefixItems",
	items: "items",
	schemaMap: "properties patternProperties $defs",
	type: "type",
	required: "required",
	enum: "enum",
	data:
		"const default $ref $id pattern format minLength maxLength minimum maximum exclusiveMinimum exclusiveMaximum " +
		"multipleOf minItems maxItems uniqueItems minProperties maxProperties readOnly writeOnly",
	annotation: "title description examples $comment deprecated",
};

type Keyword = keyof typeof KEYWORD_GROUPS;

const KEYWORDS = new Map(
	Object.entries(KEYWORD_GROUPS).flatMap(([keyword, names]) =>
		names.split(" ").map((name) => [name, keyword as Keyword]),
	),
);

const TYPES = new Set(["null", "boolean", "number", "integer", "string", "array", "object", "bytes"]);

const BYTES_KEYWORDS = new Set(["type", "minLength", "maxLength"]);

function walk(source: unknown, path: string, objects: Objects, ancestors: Set<object>): Walked {
	if (typeof source === "boolean") return { normal: source, bytes: false };
	if (source instanceof Followed) {
		throw new Error(`${path}: listOf and whileFollowed mark a state member, not a schema elsewhere`);
	}
	if (!isPlainObject(source)) throw new Error(`${path}: expected a schema`);
	if (ancestors.has(source)) throw new Error(`${path}: cyclic schema; use $defs and $ref for recursion`);
	const isBytes = source.type === "bytes";
	ancestors.add(source);
	const normal: [string, JsonValue][] = [];
	let bytes = isBytes;
	for (const [key, value] of ownEntries(source, path)) {
		const keyword = KEYWORDS.get(key);
		if (keyword === undefined || (isBytes && keyword !== "annotation" && !BYTES_KEYWORDS.has(key))) {
			throw new Error(`${path}: unsupported keyword "${key}"`);
		}
		const walked = walkKeyword(keyword, value, `${path}.${key}`, objects, ancestors);
		bytes ||= walked.bytes;
		// Annotations are dropped on schema nodes only; inside data they are ordinary keys.
		if (keyword !== "annotation") normal.push([key, walked.normal]);
	}
	ancestors.delete(source);
	if (objects === "closed" && isOpenObject(source)) {
		throw new Error(`${path}: argument objects must be closed (additionalProperties: false)`);
	}
	if (isBytes) checkBytesBounds(source, path);
	return { normal: Object.fromEntries(normal), bytes };
}

function walkKeyword(keyword: Keyword, value: unknown, path: string, objects: Objects, ancestors: Set<object>): Walked {
	switch (keyword) {
		case "schema":
			return walk(value, path, objects, ancestors);
		case "schemas":
			return walkList(value, path, objects, ancestors);
		case "items":
			return Array.isArray(value)
				? walkList(value, path, objects, ancestors)
				: walk(value, path, objects, ancestors);
		case "schemaMap": {
			if (!isPlainObject(value)) throw new Error(`${path}: expected an object of schemas`);
			const entries = ownEntries(value, path).map(
				([key, item]) => [key, walk(item, `${path}.${key}`, objects, ancestors)] as const,
			);
			return {
				normal: Object.fromEntries(entries.map(([key, item]) => [key, item.normal])),
				bytes: entries.some(([, item]) => item.bytes),
			};
		}
		case "type":
			if (typeof value !== "string" || !TYPES.has(value)) {
				throw new Error(`${path}: unsupported type ${JSON.stringify(value)}`);
			}
			return { normal: value, bytes: false };
		case "required": {
			if (!Array.isArray(value) || !value.every((name) => typeof name === "string")) {
				throw new Error(`${path}: expected an array of strings`);
			}
			const names = [...value].sort();
			return { normal: names, bytes: false };
		}
		case "enum": {
			const values = data(value, path).normal;
			if (!Array.isArray(values)) throw new Error(`${path}: expected an array`);
			const sorted = [...values].sort((a, b) => compare(JSON.stringify(a), JSON.stringify(b)));
			return { normal: sorted, bytes: false };
		}
		case "data":
		case "annotation":
			return data(value, path);
	}
}

function walkList(value: unknown, path: string, objects: Objects, ancestors: Set<object>): Walked {
	if (!Array.isArray(value)) throw new Error(`${path}: expected an array of schemas`);
	const items = Array.from(value, (item, index) => walk(item, `${path}[${index}]`, objects, ancestors));
	return {
		normal: items.map((item) => item.normal),
		bytes: items.some((item) => item.bytes),
	};
}

/** A JSON value's normal form: a copy with sorted keys. */
function data(value: unknown, path: string): Walked {
	if (!isJsonValue(value)) throw new Error(`${path}: expected JSON data (finite numbers, plain objects and arrays)`);
	return { normal: sortedCopy(value), bytes: false };
}

function sortedCopy(value: JsonValue): JsonValue {
	if (value === null || typeof value !== "object") return value;
	if (Array.isArray(value)) return value.map(sortedCopy);
	const keys = Object.keys(value).sort();
	return Object.fromEntries(keys.map((key) => [key, sortedCopy(value[key]!)]));
}

/** Data entries sorted by key; symbol keys, accessors and non-enumerable keys (not data) are refused. */
function ownEntries(source: object, path: string): [string, unknown][] {
	const entries: [string, unknown][] = [];
	for (const key of Reflect.ownKeys(source)) {
		if (typeof key === "symbol") throw new Error(`${path}: symbol keys are not supported`);
		const descriptor = Object.getOwnPropertyDescriptor(source, key)!;
		if (!("value" in descriptor)) throw new Error(`${path}.${key}: accessors are not supported`);
		if (!descriptor.enumerable) throw new Error(`${path}.${key}: non-enumerable keys are not supported`);
		entries.push([key, descriptor.value]);
	}
	return entries.sort(([a], [b]) => compare(a, b));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
	const prototype = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
}

/** An object schema that admits unknown fields. A record (pattern properties only) is allowed. */
function isOpenObject(node: Record<string, unknown>): boolean {
	const isRecord = "patternProperties" in node && !("properties" in node);
	const isObject = node.type === "object" || "properties" in node;
	return isObject && !isRecord && node.additionalProperties !== false;
}

function checkBytesBounds(node: Record<string, unknown>, path: string): void {
	for (const bound of [node.minLength, node.maxLength]) {
		if (bound !== undefined && !(Number.isSafeInteger(bound) && (bound as number) >= 0)) {
			throw new Error(`${path}: bytes bounds must be non-negative integers`);
		}
	}
}

function compare(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}
