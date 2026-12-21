// What of a config file may be shown (`pi-roam config`, `check`, the agents' tool, problems, the start result): nothing
// of a value unless its declaration's `display` says so, by JSON pointer pattern (`*`: one key). "present" shows only
// that it is set (and its key); "value" shows the value, allowed only where the schema types it throughout (no
// `unknown()`, no open object inside it); a function shows the safe label it answers. A pointer no pattern covers is
// cut back to the deepest one that is (`/` for the file). The base's own texts for schema errors are written per
// keyword, never pi-schema's message. Owners show values they validated through `shownValue`.

import type { Schema } from "@earendil-works/chord";
import type { JsonValue } from "@earendil-works/chord/json";
import { reportError } from "@earendil-works/pi-roam/v1";
import { compile, type JsonSchema, type ValidationError, type Validator } from "@earendil-works/pi-schema";

/** What may be shown of a config file, by JSON pointer pattern (`*` matches one key; `/plugins/on`, `/kinds/*\/lock`). */
export type ConfigDisplay = Readonly<Record<string, "value" | "present" | ((value: JsonValue) => JsonValue)>>;

declare const SHOWN: unique symbol;

/** A value its owner validated against a schema typed throughout: the only values a report shows. */
export type ShownValue = JsonValue & { readonly [SHOWN]: true };

/** A shown part of a value: its pointer, and its value or only that it is set. */
export type ShownLeaf = { readonly at: string; readonly value?: JsonValue; readonly present?: true };

/** What a failing display function shows in place of its label. */
export const HIDDEN_LABEL = "(hidden: its label failed)";

/**
 * Throws unless every "value" pattern of `display` lies over a part `schemas` type throughout (a declaration's
 * mistake, at `defineConfigFile`): a pattern of a shape a schema doesn't have is fine for that schema.
 */
export function checkDisplay(name: string, display: ConfigDisplay, schemas: readonly Schema[]): void {
	for (const [pattern, shown] of Object.entries(display)) {
		if (!pattern.startsWith("/")) throw new Error(`${name}: display pattern ${pattern} is no JSON pointer`);
		if (shown !== "value") continue;
		for (const schema of schemas) {
			const at = schemasAt(schema as JsonSchema, segmentsOf(pattern));
			if (at.unchecked || !at.parts.every(typedThroughout)) {
				throw new Error(`${name}: display shows ${pattern} as "value", but its schema doesn't type it throughout`);
			}
		}
	}
}

/** `value` as a shown value when `schema` types it throughout and `value` checks against it; else `undefined`. */
export function shownValue(value: JsonValue, schema: Schema): ShownValue | undefined {
	if (!typedThroughout(schema as JsonSchema)) return undefined;
	// A shown value is checked JSON of a typed schema: the one place the brand is given.
	return validatorOf(schema).check(value) ? (value as ShownValue) : undefined;
}

/** The parts of `value` `display` lets show, in document order. */
export function shownLeaves(value: JsonValue, display: ConfigDisplay): ShownLeaf[] {
	const leaves: ShownLeaf[] = [];
	const visit = (part: JsonValue, segments: readonly string[]): void => {
		const shown = displayOf(display, segments);
		if (shown !== undefined) {
			leaves.push(leafOf(part, pointerOf(segments), shown));
			return;
		}
		if (part === null || typeof part !== "object") return;
		for (const [key, child] of Array.isArray(part) ? part.entries() : Object.entries(part)) {
			visit(child, [...segments, String(key)]);
		}
	};
	visit(value, []);
	return leaves;
}

/**
 * `pointer` cut back to the deepest part `display` shows: a pattern's part, a part on the way to one (its keys are shown
 * with it), or a part inside a "value" pattern's; `/` (the file) when none.
 */
export function shownPointer(pointer: string, display: ConfigDisplay): string {
	const segments = segmentsOf(pointer);
	const patterns = Object.entries(display).map(([pattern, shown]) => ({ pattern: segmentsOf(pattern), shown }));
	for (let length = segments.length; length > 0; length--) {
		const prefix = segments.slice(0, length);
		const covered = patterns.some(({ pattern, shown }) =>
			pattern.length >= length
				? matches(pattern.slice(0, length), prefix)
				: shown === "value" && matches(pattern, prefix.slice(0, pattern.length)),
		);
		if (covered) return pointerOf(prefix);
	}
	return "/";
}

/** The schema errors of `value` against `schema`, each with its pointer and a value-free text; none when it checks. */
export function schemaErrors(schema: Schema, value: JsonValue): { readonly at: string; readonly text: string }[] {
	const validator = validatorOf(schema);
	if (validator.check(value)) return [];
	const seen = new Set<string>();
	const errors: { at: string; text: string }[] = [];
	for (const error of validator.errors(value)) {
		const at = error.path === "" ? "/" : error.path;
		const text = errorText(error);
		const key = `${at}\n${text}`;
		if (seen.has(key)) continue;
		seen.add(key);
		errors.push({ at, text });
	}
	return errors;
}

/** The words for a JSON type in an error. */
const TYPE_WORDS: Readonly<Record<string, string>> = {
	string: "a string",
	number: "a number",
	integer: "a whole number",
	boolean: "true or false",
	object: "an object",
	array: "a list",
	null: "null",
};

/** A value-free text for a schema error, by its keyword. */
function errorText(error: ValidationError): string {
	switch (error.keyword) {
		case "type": {
			// pi-schema's message names the schema's types first ("expected string or null, got number"): only those.
			const expected = /^expected (.*), got /.exec(error.message)?.[1] ?? "";
			const words = expected.split(" or ").map((type) => TYPE_WORDS[type] ?? type);
			return `wrong type: ${words.join(" or ")} is expected`;
		}
		case "required":
			return `a required key is missing: \`${lastSegment(error.path)}\``;
		case "additionalProperties":
		case "unevaluatedProperties":
			return "unknown key";
		case "enum":
		case "const":
			return "not one of the allowed values";
		case "minimum":
		case "maximum":
		case "exclusiveMinimum":
		case "exclusiveMaximum":
		case "multipleOf":
			return "out of range";
		case "minLength":
		case "minItems":
		case "minProperties":
			return "too short";
		case "maxLength":
		case "maxItems":
		case "maxProperties":
			return "too long";
		case "pattern":
		case "format":
			return "not in the expected form";
		case "anyOf":
		case "oneOf":
			return "matches none of the allowed shapes";
		default:
			return "not valid here";
	}
}

/** The compiled validators of the schemas checked so far, by schema. */
const validators = new WeakMap<Schema, Validator>();

function validatorOf(schema: Schema): Validator {
	let validator = validators.get(schema);
	if (validator === undefined) {
		// A Chord schema is a JSON Schema.
		validator = compile(schema as JsonSchema);
		validators.set(schema, validator);
	}
	return validator;
}

/** Whether each schema types its values throughout, by schema (the repo's cache rule: keyed by its owner). */
const typed = new WeakMap<object, boolean>();

/**
 * Whether `schema` types every value it admits throughout: every branch, item and property typed; objects closed or
 * a map of typed values; no `unknown()` (a schema with no type) anywhere.
 */
function typedThroughout(schema: JsonSchema): boolean {
	if (typeof schema !== "object" || schema === null) return false;
	const known = typed.get(schema);
	if (known !== undefined) return known;
	const node = schema as Readonly<Record<string, unknown>>;
	let verdict: boolean;
	if (Array.isArray(node.anyOf)) verdict = (node.anyOf as JsonSchema[]).every(typedThroughout);
	else if (Object.hasOwn(node, "const") || Array.isArray(node.enum)) verdict = true;
	else if (node.type === "object") {
		const properties = Object.values((node.properties ?? {}) as Record<string, JsonSchema>);
		const patterns = Object.values((node.patternProperties ?? {}) as Record<string, JsonSchema>);
		const closed = node.additionalProperties === false || patterns.length > 0;
		verdict = closed && [...properties, ...patterns].every(typedThroughout);
	} else if (node.type === "array") verdict = node.items !== undefined && typedThroughout(node.items as JsonSchema);
	else verdict = typeof node.type === "string" || Array.isArray(node.type);
	typed.set(schema, verdict);
	return verdict;
}

/**
 * What `schema` says of the values at the pointer `segments` (`*`: any key), through unions: the parts that type them,
 * and whether some value there is unchecked (it lies in or below an `unknown()`, or under an open object's undeclared
 * key). A path no branch can have gives no parts and nothing unchecked.
 */
function schemasAt(schema: JsonSchema, segments: readonly string[]): SchemasAt {
	if (typeof schema !== "object" || schema === null) return NOTHING_AT;
	const node = schema as Readonly<Record<string, unknown>>;
	if (Array.isArray(node.anyOf)) {
		const branches = (node.anyOf as JsonSchema[]).map((branch) => schemasAt(branch, segments));
		return { parts: branches.flatMap(({ parts }) => parts), unchecked: branches.some(({ unchecked }) => unchecked) };
	}
	if (segments.length === 0) return { parts: [schema], unchecked: false };
	// No type, no constant: `unknown()`, and everything below it is unchecked.
	if (node.type === undefined && !Object.hasOwn(node, "const") && !Array.isArray(node.enum)) {
		return { parts: [], unchecked: true };
	}
	const [first, ...rest] = segments as [string, ...string[]];
	const children: JsonSchema[] = [];
	let unchecked = false;
	if (node.type === "object") {
		const properties = (node.properties ?? {}) as Record<string, JsonSchema>;
		const patterns = Object.values((node.patternProperties ?? {}) as Record<string, JsonSchema>);
		// An open object's undeclared keys hold anything: a declared field of it stays typed.
		const open = node.additionalProperties !== false && patterns.length === 0;
		if (first === "*") {
			children.push(...Object.values(properties), ...patterns);
			unchecked = open;
		} else if (Object.hasOwn(properties, first)) children.push(properties[first]!);
		else {
			children.push(...patterns);
			unchecked = open;
		}
	} else if (node.type === "array" && node.items !== undefined) children.push(node.items as JsonSchema);
	const below = children.map((child) => schemasAt(child, rest));
	return {
		parts: below.flatMap(({ parts }) => parts),
		unchecked: unchecked || below.some((at) => at.unchecked),
	};
}

/** What a schema says of the values at a pointer (`schemasAt`). */
type SchemasAt = { readonly parts: readonly JsonSchema[]; readonly unchecked: boolean };

/** A path a schema can't have. */
const NOTHING_AT: SchemasAt = { parts: [], unchecked: false };

/** The display rule of the part at `segments`: the first pattern matching it exactly. */
function displayOf(display: ConfigDisplay, segments: readonly string[]): ConfigDisplay[string] | undefined {
	for (const [pattern, shown] of Object.entries(display)) {
		if (matches(segmentsOf(pattern), segments)) return shown;
	}
	return undefined;
}

/** The shown leaf of `value` at `at` by its rule; a label that throws shows `HIDDEN_LABEL`. */
function leafOf(value: JsonValue, at: string, shown: ConfigDisplay[string]): ShownLeaf {
	if (shown === "present") return { at, present: true };
	if (shown === "value") return { at, value };
	try {
		return { at, value: shown(value) };
	} catch (error) {
		// The log gets where and the error's kind, never its message: it may quote the value.
		reportError(`pi-roam: the display label of ${at} failed`, error instanceof Error ? error.name : typeof error);
		return { at, value: HIDDEN_LABEL };
	}
}

/** Whether `pattern` (with `*` for one key) matches the pointer `segments` exactly. */
function matches(pattern: readonly string[], segments: readonly string[]): boolean {
	return pattern.length === segments.length && pattern.every((part, i) => part === "*" || part === segments[i]);
}

/** A JSON pointer's segments, unescaped (`~1` is `/`, `~0` is `~`). */
export function segmentsOf(pointer: string): string[] {
	if (pointer === "" || pointer === "/") return [];
	return pointer
		.slice(1)
		.split("/")
		.map((segment) => segment.replaceAll("~1", "/").replaceAll("~0", "~"));
}

/** The JSON pointer of `segments`, escaped. */
export function pointerOf(segments: readonly string[]): string {
	if (segments.length === 0) return "/";
	return segments.map((segment) => `/${segment.replaceAll("~", "~0").replaceAll("/", "~1")}`).join("");
}

function lastSegment(pointer: string): string {
	return segmentsOf(pointer).at(-1) ?? "";
}
