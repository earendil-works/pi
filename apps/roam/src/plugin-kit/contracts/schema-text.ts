// A contract's version as its author reads it (`versionChanges`): what two of one number differ in, member by member, and
// a JSON schema written as a TypeScript type (`schemaText`), with the bounds a type lacks.

import type { JsonValue } from "@earendil-works/chord/json";
import type { DeclaredVersion } from "./contract-files.ts";

/** What `was` and `is`, one version of a contract in two releases, differ in: a sentence each. */
export function versionChanges(was: DeclaredVersion, is: DeclaredVersion): readonly string[] {
	const changes: string[] = [];
	const [paramsWere, paramsAre] = [schemaText(was.params), schemaText(is.params)];
	if (paramsWere !== paramsAre) changes.push(`its params were ${paramsWere}, are ${paramsAre}`);
	for (const [name, parts] of Object.entries(was.members)) {
		const now = is.members[name];
		if (now === undefined) changes.push(`${name} is gone`);
		else
			for (const part of new Set([...Object.keys(parts), ...Object.keys(now)])) {
				const [before, after] = [written(parts[part]), written(now[part])];
				if (before !== after) changes.push(`${PART[part]?.(name) ?? `${name}'s ${part}`} ${before}, now ${after}`);
			}
	}
	for (const name of Object.keys(is.members)) if (!(name in was.members)) changes.push(`${name} is new`);
	for (const [name, gives] of Object.entries(was.ticks)) {
		const now = is.ticks[name];
		if (now === undefined) changes.push(`the tick ${name} is gone`);
		else if (now.join() !== gives.join())
			changes.push(`the tick ${name} gave ${gives.join(", ")}, gives ${now.join(", ")}`);
	}
	for (const name of Object.keys(is.ticks)) if (!(name in was.ticks)) changes.push(`the tick ${name} is new`);
	return changes;
}

/** How a member's part starts its sentence. */
const PART: Readonly<Record<string, (name: string) => string>> = {
	state: (name) => `${name} was`,
	args: (name) => `${name} took`,
	result: (name) => `${name} answered`,
	event: (name) => `the event ${name} was`,
};

function written(schema: JsonValue | undefined): string {
	return schema === undefined ? "nothing" : schemaText(schema);
}

/** `schema`, a JSON schema, as a type: `{ text: string; voice?: string }`, a bound after it (`string (max 200)`). */
export function schemaText(schema: JsonValue): string {
	if (typeof schema !== "object" || schema === null || Array.isArray(schema))
		return schema === true ? "anything" : "nothing";
	const { type, const: constant, enum: values, anyOf, allOf, items, prefixItems } = schema;
	if (constant !== undefined) return JSON.stringify(constant);
	if (Array.isArray(values)) return values.map((value) => JSON.stringify(value)).join(" | ");
	if (Array.isArray(anyOf)) return anyOf.map(schemaText).join(" | ");
	if (Array.isArray(allOf)) return allOf.map(schemaText).join(" & ");
	if (Array.isArray(prefixItems)) return `[${prefixItems.map(schemaText).join(", ")}]`;
	if (type === "array") return `${grouped(schemaText(items ?? true))}[]${boundsOf(schema)}`;
	if (type === "object") return objectText(schema);
	const name = typeof type === "string" ? (type === "integer" ? "integer" : type) : "anything";
	return `${name}${boundsOf(schema)}`;
}

function objectText(schema: { readonly [key: string]: JsonValue }): string {
	const { properties = {}, patternProperties, required = [] } = schema;
	const needed = new Set(required as readonly string[]);
	const fields = Object.entries(properties as { readonly [name: string]: JsonValue }).map(
		([name, value]) => `${name}${needed.has(name) ? "" : "?"}: ${schemaText(value)}`,
	);
	for (const value of Object.values((patternProperties ?? {}) as { readonly [pattern: string]: JsonValue }))
		fields.push(`[key]: ${schemaText(value)}`);
	return fields.length === 0 ? "{}" : `{ ${fields.join("; ")} }`;
}

function grouped(text: string): string {
	return / [|&] /.test(text) && !text.startsWith("{") ? `(${text})` : text;
}

/** What a type can't say, and a version can't change either: bounds, a pattern, a default. */
function boundsOf(schema: { readonly [key: string]: JsonValue }): string {
	const said = BOUNDS.flatMap(([key, word]) =>
		schema[key] === undefined ? [] : [`${word} ${JSON.stringify(schema[key])}`],
	);
	return said.length === 0 ? "" : ` (${said.join(", ")})`;
}

const BOUNDS = [
	["minLength", "min"],
	["maxLength", "max"],
	["minimum", "min"],
	["maximum", "max"],
	["minItems", "min"],
	["maxItems", "max"],
	["pattern", "pattern"],
	["default", "default"],
] as const;
