import { Type } from "typebox";
import { describe, expect, test } from "vitest";
import { createCodemodeExtension } from "../src/extensions/codemode/index.ts";
import { toCodemodeDeclaration } from "../src/extensions/codemode/tool.ts";

describe("codemode promptGuidelines normalization", () => {
	test("toCodemodeDeclaration handles non-array guidelines gracefully", () => {
		const tool = {
			name: "sample_tool",
			label: "Sample",
			description: "Sample description",
			parameters: Type.Object({}),
			execute: async () => ({ content: [], details: undefined }),
		};
		const decl = toCodemodeDeclaration(tool, "not-an-array" as unknown as readonly string[]);
		expect(decl.description).toBe("Sample description");
	});

	test("createCodemodeExtension normalizes non-array tool.promptGuidelines", async () => {
		let registered: any;
		const pi = {
			getSettings: () => ({}),
			appendEntry: () => {},
			registerTool: (def: any) => {
				registered = def;
			},
			getAllTools: () => [
				{
					name: "mcp_tool",
					description: "MCP tool",
					parameters: Type.Object({}),
					promptGuidelines: "non-array-guideline",
				},
			],
		};

		createCodemodeExtension()(pi as any);
		expect(registered).toBeDefined();
		const res = await registered.execute("call-1", { code: 'return "ok";' }, new AbortController().signal);
		expect(res).toBeDefined();
	});
});
