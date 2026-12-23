// Params declarations: the policy for params fields and the closed object schema checked on every get.

import type { JsonValue } from "../json.ts";
import {
	type BooleanSchema,
	type IntegerSchema,
	isOptional,
	type LiteralsSchema,
	type Optional,
	type Schema,
	type StringSchema,
} from "./schema.ts";
import { snapshotSchema } from "./snapshot.ts";

/** A params field: a string, an integer, a boolean or a union of string literals; constraints allowed, no default. */
type ParamSchema = (StringSchema | IntegerSchema | BooleanSchema | LiteralsSchema<string>) & {
	readonly default?: never;
};

/** Params: a flat record of required fields, in identity order. */
export type Params = { readonly [field: string]: ParamSchema };

/** Refuses optional params fields, which the field types alone admit. */
export type RequiredFields<P extends Params> = {
	[F in keyof P]: P[F] extends Optional ? never : P[F];
};

export type ParamsData = {
	/** Field names in identity order. */
	readonly fields: readonly string[];
	/** The closed object schema of all fields. */
	readonly schema: Schema;
	/** `[field, normal form]` pairs in identity order. */
	readonly normal: JsonValue;
};

/** Reads declared params fields: each a required str(), int(), bool() or oneOf(...) of strings, constraints allowed. */
export function readParams(declared: readonly [string, unknown][], path: string): ParamsData {
	const fields = declared.map(([field, schema]) => {
		const fieldPath = `${path}.${field}`;
		// Made only to be thrown: a page declares hundreds of params, and an Error captures its stack.
		const refused = () =>
			new Error(`${fieldPath}: a param is a required str(), int(), bool() or oneOf(...) of strings`);
		if (isOptional(schema)) throw refused();
		const snapshot = snapshotSchema(schema, fieldPath);
		if (!isParamSchema(snapshot.normal)) throw refused();
		return [field, snapshot] as const;
	});
	const schema = {
		type: "object",
		properties: Object.fromEntries(fields.map(([field, snapshot]) => [field, snapshot.schema])),
		required: fields.map(([field]) => field),
		additionalProperties: false,
	};
	return {
		fields: fields.map(([field]) => field),
		schema,
		normal: fields.map(([field, snapshot]) => [field, snapshot.normal]),
	};
}

/** What `joinKey` escapes in a part: its separator and the escape itself. */
const SPECIAL = /[\\|]/;

/** Joins key parts with `|`, each escaped (`\\` and `|`), so two different part lists never join to one key. */
export function joinKey(parts: readonly string[]): string {
	// Most keys have nothing to escape: joined as they are, no list mapped (a key is made per get and per hold).
	for (let index = 0; index < parts.length; index++) {
		if (SPECIAL.test(parts[index]!)) return parts.map(escapedPart).join("|");
	}
	return parts.join("|");
}

function escapedPart(part: string): string {
	return SPECIAL.test(part) ? part.replaceAll("\\", "\\\\").replaceAll("|", "\\|") : part;
}

type SchemaNode = { readonly [keyword: string]: JsonValue };

function isParamSchema(normal: JsonValue): boolean {
	const node = normal as SchemaNode;
	if (node.anyOf !== undefined) {
		return Object.keys(node).length === 1 && Array.isArray(node.anyOf) && node.anyOf.every(isStringLiteral);
	}
	const allowed = PARAM_KEYWORDS.get(node.type);
	return allowed !== undefined && Object.keys(node).every((key) => allowed.has(key));
}

/** Keywords a params field may use, by type. */
const PARAM_KEYWORDS = new Map<unknown, ReadonlySet<string>>([
	["string", new Set(["type", "minLength", "maxLength", "pattern", "format"])],
	["integer", new Set(["type", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf"])],
	["boolean", new Set(["type"])],
]);

function isStringLiteral(branch: JsonValue): boolean {
	const node = branch as SchemaNode;
	return node.type === "string" && typeof node.const === "string" && Object.keys(node).length === 2;
}
