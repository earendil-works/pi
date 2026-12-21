// Chord declarations that can be embedded under an MCP tool's input and output objects.
import { checkValue, NAME_MAX, obj, opt, type Schema, str, ThingId } from "@earendil-works/pi-roam/v1";

export const Name = str({ min: 1, max: NAME_MAX });
export const Target = obj({ thing: ThingId });

export function makeSchema(input: Schema) {
	return obj({ name: Name, input: embedded(input) });
}

// Chord drops exactly these annotations before deciding whether the handler takes just ctx.
const annotations = new Set(["title", "description", "examples", "$comment", "deprecated"]);

export function methodInput(args: Schema, readOnly: boolean) {
	embedded(args);
	const noArgs = args.type === "null" && Object.keys(args).every((key) => key === "type" || annotations.has(key));
	const optional = readOnly && args.type === "object" && checkValue(args, {}) === undefined;
	return { noArgs, input: noArgs ? Target : obj({ thing: ThingId, args: optional ? opt(args) : args }) };
}

// A $ref would resolve against the wrapper instead of the declaration. Bytes cannot cross JSON, even in a
// result: detecting this after a write could make the client retry a mutation that already succeeded.
export function embedded(schema: Schema) {
	visit(schema);
	return schema;
}

// Only descend into schema keywords, never data (examples, const, etc.) or property names.
function visit(node: unknown) {
	if (!node || typeof node !== "object") return;
	if (Array.isArray(node)) {
		for (const child of node) visit(child);
		return;
	}
	for (const [key, value] of Object.entries(node)) {
		if (key === "$ref" || (key === "type" && value === "bytes"))
			throw new Error(`roam-mcp: unsupported schema: ${key === "$ref" ? key : "bytes"}`);
		switch (key) {
			case "properties":
			case "patternProperties":
			case "$defs":
				for (const child of Object.values(value)) visit(child);
				break;
			case "additionalProperties":
			case "additionalItems":
			case "items":
			case "prefixItems":
			case "allOf":
			case "anyOf":
			case "oneOf":
				visit(value);
		}
	}
}
