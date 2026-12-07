import { describe, expect, it } from "vitest";
import { isMcpInputSchemaDeclarable, normalizeMcpInputSchema } from "../src/index.ts";

describe("normalizeMcpInputSchema", () => {
	it("adds type object and empty properties when missing", () => {
		expect(normalizeMcpInputSchema({})).toEqual({ type: "object", properties: {} });
		expect(normalizeMcpInputSchema({ type: "object" })).toEqual({ type: "object", properties: {} });
	});

	it("keeps the schema's own keywords", () => {
		const schema = {
			type: "object",
			properties: { query: { type: "string" } },
			required: ["query"],
			additionalProperties: false,
		};
		expect(normalizeMcpInputSchema(schema)).toEqual(schema);
		expect(normalizeMcpInputSchema({ properties: { a: {} }, $defs: { x: {} } })).toEqual({
			type: "object",
			properties: { a: {} },
			$defs: { x: {} },
		});
	});
});

describe("isMcpInputSchemaDeclarable", () => {
	it("accepts property names every provider takes, at any depth", () => {
		expect(isMcpInputSchemaDeclarable({ type: "object", properties: { "a.b-c_1": { type: "string" } } })).toBe(true);
		// Names in data (enum values, defaults) are not property names.
		expect(isMcpInputSchemaDeclarable({ properties: { op: { enum: ["$gt"], default: { $gt: 1 } } } })).toBe(true);
	});

	it("rejects other property names, also nested and in definitions", () => {
		expect(isMcpInputSchemaDeclarable({ properties: { $vectorSearch: {} } })).toBe(false);
		expect(isMcpInputSchemaDeclarable({ properties: { filter: { properties: { "StartTime<": {} } } } })).toBe(false);
		expect(isMcpInputSchemaDeclarable({ properties: {}, $defs: { x: { properties: { "a b": {} } } } })).toBe(false);
		expect(isMcpInputSchemaDeclarable({ properties: { ["x".repeat(65)]: {} } })).toBe(false);
	});
});
