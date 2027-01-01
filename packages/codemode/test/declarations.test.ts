import { describe, expect, it } from "vitest";
import {
	describeToolOutput,
	renderDeclarations,
	renderToolSample,
	renderToolSignature,
	resolveSchemaRef,
	schemaToType,
} from "../src/index.ts";

const execute = () => undefined;

describe("schemaToType", () => {
	it("renders primitives, literals, and unions", () => {
		expect(schemaToType({ type: "string" })).toBe("string");
		expect(schemaToType({ type: "integer" })).toBe("number");
		expect(schemaToType({ type: ["string", "null"] })).toBe("string | null");
		expect(schemaToType({ const: "a" })).toBe('"a"');
		expect(schemaToType({ enum: ["a", 1, null] })).toBe('"a" | 1 | null');
		expect(schemaToType({ anyOf: [{ type: "string" }, { type: "number" }] })).toBe("string | number");
		expect(schemaToType({ anyOf: [{ type: "string" }, {}] })).toBe("unknown");
		expect(schemaToType({ allOf: [{ anyOf: [{ type: "string" }, { type: "number" }] }, { const: 1 }] })).toBe(
			"(string | number) & 1",
		);
		expect(schemaToType({ $ref: "#/defs/x" })).toBe("unknown");
		expect(schemaToType(true)).toBe("unknown");
		expect(schemaToType(false)).toBe("never");
	});

	it("renders objects on one line with sorted properties", () => {
		expect(
			schemaToType({
				type: "object",
				properties: { city: { type: "string" }, "max-lines": { type: "number" } },
				required: ["city"],
				additionalProperties: false,
			}),
		).toBe('{ city: string; "max-lines"?: number; }');
		expect(schemaToType({ type: "object", additionalProperties: { type: "number" } })).toBe(
			"{ [key: string]: number; }",
		);
		expect(schemaToType({ type: "object" })).toBe("{ [key: string]: unknown; }");
		expect(schemaToType({ type: "object", properties: {}, additionalProperties: false })).toBe("{}");
	});

	it("puts property descriptions on comment lines", () => {
		expect(
			schemaToType({
				type: "object",
				properties: {
					weather: {
						type: "array",
						description: "look up weather for a given list of locations",
						items: { type: "object", properties: { location: { type: "string" } }, required: ["location"] },
					},
				},
				required: ["weather"],
			}),
		).toBe("{\n  // look up weather for a given list of locations\n  weather: Array<{ location: string; }>;\n}");
		expect(
			schemaToType({
				type: "object",
				properties: {
					outer: {
						type: "object",
						description: "Outer",
						properties: { inner: { type: "string", description: "Inner" } },
					},
				},
			}),
		).toBe("{\n  // Outer\n  outer?: {\n    // Inner\n    inner?: string;\n  };\n}");
	});

	// https://github.com/earendil-works/pi/issues/10707
	it("puts constraints the type cannot express on property comment lines", () => {
		expect(
			schemaToType({
				type: "object",
				properties: {
					timeoutMs: {
						type: "integer",
						minimum: 0,
						maximum: 30000,
						default: 0,
						description: "Wait in milliseconds.",
					},
					id: { type: "string", pattern: "^[a-z]+$", maxLength: 8 },
					tags: { type: "array", items: { type: "string" }, maxItems: 5, uniqueItems: true, deprecated: true },
					name: { type: "string" },
				},
				required: ["id"],
			}),
		).toBe(
			[
				"{",
				"  // @maxLength 8 @pattern ^[a-z]+$",
				"  id: string;",
				"  name?: string;",
				"  // @maxItems 5 @uniqueItems @deprecated",
				"  tags?: Array<string>;",
				"  // Wait in milliseconds.",
				"  // @integer @minimum 0 @maximum 30000 @default 0",
				"  timeoutMs?: number;",
				"}",
			].join("\n"),
		);
	});

	it("reads constraints of optional fields from the non-null branch", () => {
		// Pydantic's `limit: int | None = Field(None, ge=1, le=100)`.
		expect(
			schemaToType({
				type: "object",
				properties: {
					limit: {
						anyOf: [{ type: "integer", minimum: 1, maximum: 100 }, { type: "null" }],
						default: null,
						title: "Limit",
					},
				},
			}),
		).toBe("{\n  // @integer @minimum 1 @maximum 100\n  limit?: number | null;\n}");
		// Constraints of the property and the branch both apply.
		expect(
			schemaToType({
				type: "object",
				properties: {
					n: {
						anyOf: [{ type: "integer", minimum: 10, maximum: 50, format: "int32" }, { type: "null" }],
						minimum: 0,
						maximum: 20,
						format: "port",
					},
				},
			}),
		).toBe("{\n  // @integer @minimum 10 @maximum 20 @format port @format int32\n  n?: number | null;\n}");
	});

	it("reads draft-04 boolean exclusive bounds", () => {
		expect(
			schemaToType({
				type: "object",
				properties: {
					n: { type: "integer", minimum: 0, exclusiveMinimum: true, maximum: 10, exclusiveMaximum: false },
					m: { anyOf: [{ type: "number", maximum: 5, exclusiveMaximum: true }, { type: "null" }], maximum: 8 },
				},
			}),
		).toBe(
			[
				"{",
				"  // @maximum 8 @exclusiveMaximum 5",
				"  m?: number | null;",
				"  // @integer @exclusiveMinimum 0 @maximum 10",
				"  n?: number;",
				"}",
			].join("\n"),
		);
	});

	it("leaves out long tags and escapes line terminators", () => {
		expect(
			schemaToType({
				type: "object",
				properties: { config: { type: "object", default: { text: "x".repeat(100) } } },
			}),
		).toBe("{ config?: { [key: string]: unknown; }; }");
		expect(
			schemaToType({
				type: "object",
				properties: {
					sep: { type: "string", pattern: "^[\r\n\u2028\u2029]$", default: "\u2028", description: "a\u2028b" },
				},
			}),
		).toBe(
			[
				"{",
				"  // a",
				"  // b",
				'  // @pattern ^[\\u000d\\u000a\\u2028\\u2029]$ @default "\\u2028"',
				"  sep?: string;",
				"}",
			].join("\n"),
		);
	});

	it("drops constraint tags before rendering a type over the budget as unknown", () => {
		const schema = { type: "object", properties: { n: { type: "integer", minimum: 1 } } };
		expect(schemaToType(schema)).toBe("{\n  // @integer @minimum 1\n  n?: number;\n}");
		expect(schemaToType(schema, { maxChars: 20 })).toBe("{ n?: number; }");
		expect(schemaToType(schema, { maxChars: 10 })).toBe("unknown");
	});

	it("resolves local references and stops at recursive ones", () => {
		const schema = {
			type: "object",
			properties: {
				item: { $ref: "#/$defs/Item" },
				legacy: { $ref: "#/definitions/Legacy" },
				remote: { $ref: "https://example.com/schema.json" },
			},
			required: ["item"],
			$defs: {
				Item: {
					type: "object",
					properties: { id: { type: "string" }, parent: { $ref: "#/$defs/Item" } },
					required: ["id"],
				},
			},
			definitions: { Legacy: { enum: ["a", "b"] } },
		};
		expect(schemaToType(schema)).toBe(
			'{ item: { id: string; parent?: unknown; }; legacy?: "a" | "b"; remote?: unknown; }',
		);
	});

	it("renders arrays and tuples", () => {
		expect(schemaToType({ type: "array", items: { type: "string" } })).toBe("Array<string>");
		expect(schemaToType({ type: "array", prefixItems: [{ type: "string" }, { type: "number" }] })).toBe(
			"[string, number]",
		);
		expect(schemaToType({ type: "array" })).toBe("unknown[]");
	});

	it("renders types over the budget as unknown", () => {
		const properties = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`field${i}`, { type: "string" }]));
		const schema = { type: "object", properties };
		expect(schemaToType(schema, { maxChars: 100 })).toBe("unknown");
		expect(schemaToType(schema)).toContain("field49?: string;");
	});

	it("preserves sibling properties alongside allOf, anyOf, oneOf, and $ref", () => {
		// Root anyOf beside sibling properties must not discard the declared properties.
		const rootAnyOf = {
			type: "object",
			required: ["requestId"],
			properties: {
				requestId: { type: "string" },
				query: { type: "string" },
				ids: { type: "array", items: { type: "string" } },
			},
			anyOf: [{ required: ["query"] }, { required: ["ids"] }],
		};
		const rootRendered = schemaToType(rootAnyOf);
		expect(rootRendered).toContain("requestId: string;");
		expect(rootRendered).toContain("query?: string;");
		expect(rootRendered).toContain("ids?: Array<string>;");

		// Nested allOf carrying a conditional (if/then) beside sibling properties must preserve
		// all sibling properties instead of collapsing to unknown.
		const allOfConditional = {
			type: "object",
			required: ["id", "kind"],
			properties: {
				id: { type: "string" },
				kind: { type: "string" },
				token: { type: "string" },
			},
			allOf: [
				{
					if: { properties: { kind: { const: "special" } }, required: ["kind"] },
					then: { required: ["token"] },
				},
			],
		};
		expect(schemaToType(allOfConditional)).toBe("{ id: string; kind: string; token?: string; }");

		// Sibling properties alongside a local $ref are intersected cleanly.
		const refWithSiblings = {
			type: "object",
			properties: {
				entry: {
					$ref: "#/$defs/Base",
					properties: { extra: { type: "number" } },
					required: ["extra"],
				},
			},
			$defs: {
				Base: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
			},
		};
		expect(schemaToType(refWithSiblings)).toBe("{ entry?: { id: string; } & { extra: number; }; }");
	});

	it("falls back to definition-site description on $ref properties while preferring use-site", () => {
		const schema = {
			type: "object",
			required: ["createdAt"],
			properties: {
				createdAt: { $ref: "#/$defs/IsoTimestamp" },
				updatedAt: {
					$ref: "#/$defs/IsoTimestamp",
					description: "Last modification timestamp.",
				},
				cyclic: { $ref: "#/$defs/Loop" },
			},
			$defs: {
				IsoTimestamp: {
					type: "string",
					description: "RFC 3339 UTC timestamp.",
				},
				Loop: { $ref: "#/$defs/Loop" },
			},
		};
		expect(schemaToType(schema)).toBe(
			[
				"{",
				"  // RFC 3339 UTC timestamp.",
				"  createdAt: string;",
				"  cyclic?: unknown;",
				"  // Last modification timestamp.",
				"  updatedAt?: string;",
				"}",
			].join("\n"),
		);
	});
});

describe("resolveSchemaRef", () => {
	const item = { type: "string" };
	const root = { $defs: { item, "a/b": item, "c~d": item, "e f": item } };

	it("resolves local references with escaped segments", () => {
		expect(resolveSchemaRef("#", root)).toBe(root);
		expect(resolveSchemaRef("#/$defs/item", root)).toBe(item);
		expect(resolveSchemaRef("#/$defs/a~1b", root)).toBe(item);
		expect(resolveSchemaRef("#/$defs/c~0d", root)).toBe(item);
		expect(resolveSchemaRef("#/$defs/e%20f", root)).toBe(item);
	});

	it("returns undefined for remote, missing, and malformed references", () => {
		expect(resolveSchemaRef("other.json#/$defs/item", root)).toBeUndefined();
		expect(resolveSchemaRef("#/$defs/missing", root)).toBeUndefined();
		expect(resolveSchemaRef("#/$defs/%E0%A4%A", root)).toBeUndefined();
	});
});

describe("describeToolOutput", () => {
	it("names nothing for a string, an object's fields one level deep with const values, and union variants' fields", () => {
		expect(describeToolOutput("t", { type: "string" })).toBeUndefined();
		const result = {
			type: "object",
			properties: {
				kind: { const: "page" },
				items: { type: "array" },
				meta: { type: "object", properties: { next: { type: "string" } }, required: ["next"] },
			},
			required: ["kind", "items"],
		};
		expect(describeToolOutput("t", result)).toBe('`{ kind: "page", items, meta?: { next } }`');
		const union = { anyOf: [{ $ref: "#/$defs/Ok" }, { type: "object", properties: { error: { type: "string" } } }] };
		const withDefs = { ...union, $defs: { Ok: { type: "object", properties: { value: {} }, required: ["value"] } } };
		expect(describeToolOutput("t", withDefs)).toBe("`{ value } | { error? }`");
	});

	it("renders a short type whole and points to api() for a long one (#11501)", () => {
		expect(describeToolOutput("count", { type: "number" })).toBe("`number`");
		const entries = {
			type: "array",
			items: { type: "object", properties: { id: { type: "string", description: "Id" } } },
		};
		expect(describeToolOutput("entries", entries)).toBe('a value; `await api("entries")` shows its type');
	});
});

describe("tool declarations", () => {
	it("renders signatures with normalized identifiers", () => {
		expect(
			renderToolSignature({
				name: "hidden-dynamic-tool",
				inputSchema: {
					type: "object",
					properties: { city: { type: "string" } },
					required: ["city"],
					additionalProperties: false,
				},
				outputSchema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] },
			}),
		).toBe("hidden_dynamic_tool(args: { city: string; }): Promise<{ ok: boolean; }>;");
		expect(renderToolSignature({ name: "free" })).toBe("free(args: unknown): Promise<unknown>;");
	});

	it("renders output schemas shaped like an MCP CallToolResult as plain types", () => {
		const outputSchema = {
			type: "object",
			properties: {
				content: { type: "array", items: { type: "object" } },
				isError: { type: "boolean" },
				_meta: { type: "object" },
			},
			required: ["content"],
		};
		expect(
			renderToolSignature({ name: "plain", inputSchema: { type: "object", properties: {} }, outputSchema }),
		).toBe(
			"plain(args: { [key: string]: unknown; }): Promise<{ _meta?: { [key: string]: unknown; }; content: Array<{ [key: string]: unknown; }>; isError?: boolean; }>;",
		);
	});

	it("renders the per-tool sample", () => {
		expect(renderToolSample({ name: "foo", description: "bar", inputSchema: { type: "string" } })).toBe(
			"bar\n\ncodemode tool declaration:\n```ts\ndeclare const tools: { foo(args: string): Promise<unknown>; };\n```",
		);
	});
});

describe("renderDeclarations", () => {
	it("renders tools and globals", () => {
		const text = renderDeclarations({
			tools: [
				{
					name: "read",
					description: "Read a file.\nSecond line.",
					inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
					outputSchema: { type: "string" },
					execute,
				},
				{ name: "remote-api", execute },
			],
			globals: [{ name: "attach", description: "Attach it.", inputSchema: { type: "string" }, execute }],
		});
		expect(text).toBe(
			[
				"declare const tools: {",
				"  /**",
				"   * Read a file.",
				"   * Second line.",
				"   */",
				"  read(args: { path: string; }): Promise<string>;",
				"  remote_api(args: unknown): Promise<unknown>;",
				"};",
				"",
				"/** Attach it. */",
				"declare function attach(args: string): Promise<unknown>;",
			].join("\n"),
		);
	});

	it("renders namespaced globals and explicit signatures", () => {
		const text = renderDeclarations({
			globals: [
				{
					name: "models.list",
					description: "List models.",
					signature: "(type: string): Promise<string[]>",
					execute,
				},
				{ name: "models.get", inputSchema: { type: "string" }, execute },
				{ name: "plain", signature: "(): void", execute },
			],
		});
		expect(text).toBe(
			[
				"declare function plain(): void;",
				"",
				"declare const models: {",
				"  /** List models. */",
				"  list(type: string): Promise<string[]>;",
				"  get(args: string): Promise<unknown>;",
				"};",
			].join("\n"),
		);
	});

	it("escapes comment terminators in descriptions", () => {
		const text = renderDeclarations({ tools: [{ name: "x", description: "a */ b", execute }] });
		expect(text).toContain("/** a *\\/ b */");
	});
});
