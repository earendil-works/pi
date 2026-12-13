// The things layer's worker contract (`contract.worker.ts`, target §6), its types: `defineTool` takes `direct` and
// `scope` and infers `args` from `parameters`; a declaration without `direct` is a `CodeModeTool` and must declare
// `structuredOutputSchema` and answer its value on every success (error results and parks may leave it out), one with
// `direct: true` is a `DirectTool` and need not; neither takes `deferred` or `callers`; a part's tools are checked the
// same way. The cases are type checks (`npm run check` fails when one breaks); each also runs, so a renamed export fails
// here too.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { int, obj, str } from "@earendil-works/p4/v1";
import type { CodeModeTool, DirectTool, HarnessPart } from "@earendil-works/p4/v1/worker/harness";
import { answered, defineTool } from "@earendil-works/p4/v1/worker/harness";

/** A tool's answer for the cases. */
const answer = async (text: string) => ({ output: [{ type: "text" as const, text }], structuredOutput: text });

describe("defineTool", () => {
	it("takes `direct` and `scope`, and types `args` from `parameters`", () => {
		const tool = defineTool({
			name: "pi__notes__notes__read",
			description: "Reads.",
			parameters: obj({ notebook: str() }),
			structuredOutputSchema: str(),
			scope: "main",
			execute: async ({ notebook }) => answer(notebook),
		});
		const direct = defineTool({
			name: "bash",
			description: "Runs.",
			parameters: obj({ command: str() }),
			direct: true,
			execute: async ({ command }) => answer(command),
		});
		defineTool({
			name: "pi__notes__notes__list",
			description: "Lists.",
			parameters: obj({ notebook: str() }),
			structuredOutputSchema: str(),
			// @ts-expect-error `args` is typed by `parameters`: there is no `page`.
			execute: async ({ page }) => answer(page),
		});
		defineTool({
			name: "pi__notes__notes__list",
			description: "Lists.",
			parameters: obj({}),
			structuredOutputSchema: str(),
			// @ts-expect-error `scope` is "main" or absent.
			scope: "subagents",
			execute: async () => answer(""),
		});
		assert.deepEqual([tool.scope, direct.direct], ["main", true]);
	});

	it("answers a `CodeModeTool` for a declaration without `direct`, a `DirectTool` for one with `direct: true`", () => {
		const behind: CodeModeTool = defineTool({
			name: "pi__notes__notes__read",
			description: "Reads.",
			parameters: obj({}),
			structuredOutputSchema: str(),
			execute: async () => answer(""),
		});
		const direct: DirectTool = defineTool({
			name: "bash",
			description: "Runs.",
			parameters: obj({}),
			direct: true,
			execute: async () => answer(""),
		});
		// @ts-expect-error a direct tool is no tool behind code mode.
		const wrong: CodeModeTool = direct;
		assert.deepEqual([behind.direct, direct.direct, wrong.direct], [undefined, true, true]);
	});

	it("refuses a tool behind code mode without `structuredOutputSchema`, and lets a direct one leave it out", () => {
		// @ts-expect-error behind code mode, a tool declares what scripts get back.
		defineTool({
			name: "pi__notes__notes__list",
			description: "Lists.",
			parameters: obj({}),
			execute: async () => answer(""),
		});
		const direct = defineTool({
			name: "read",
			description: "Reads a file.",
			parameters: obj({}),
			direct: true,
			execute: async () => ({ output: [] }),
		});
		assert.equal(direct.structuredOutputSchema, undefined);
	});

	it("takes neither `deferred` nor `callers`: `direct` decides them", () => {
		// Opus S2, review round 1: a direct tool for scripts only was offered to no one.
		defineTool({
			name: "read",
			description: "Reads.",
			parameters: obj({}),
			// @ts-expect-error the harness gives `callers` (no overload takes a direct tool with them).
			direct: true,
			callers: ["tools"],
			execute: async () => answer(""),
		});
		defineTool({
			name: "pi__notes__notes__list",
			description: "Lists.",
			parameters: obj({}),
			structuredOutputSchema: str(),
			// @ts-expect-error the harness gives `deferred`.
			deferred: true,
			execute: async () => answer(""),
		});
	});

	it("requires the schema's value on a successful result", () => {
		const item = { name: "pi__probe__probe__add", description: "Adds.", parameters: obj({ n: int() }) };
		const ok = defineTool({
			...item,
			structuredOutputSchema: obj({ item: str() }),
			execute: async () => answered({ item: "a" }),
		});
		defineTool({
			...item,
			structuredOutputSchema: obj({ item: str() }),
			execute: async () => ({ output: [], structuredOutput: { item: "a" } }),
		});
		defineTool({
			...item,
			structuredOutputSchema: obj({ item: str() }),
			// @ts-expect-error the value is of the schema's type.
			execute: async () => answered({ item: 42 }),
		});
		defineTool({
			...item,
			structuredOutputSchema: obj({ item: str() }),
			// @ts-expect-error the value is of the schema's type, also in a literal.
			execute: async () => ({ output: [], structuredOutput: { item: 42 } }),
		});
		defineTool({
			...item,
			structuredOutputSchema: obj({ item: str() }),
			// @ts-expect-error `isError: false` is a success: it carries the value.
			execute: async () => ({ output: [], isError: false }),
		});
		defineTool({
			...item,
			structuredOutputSchema: obj({ item: str() }),
			// @ts-expect-error a result that may be a success (`isError` a boolean) carries the value.
			execute: async ({ n }) => ({ output: [], isError: n > 1 }),
		});
		assert.equal(ok.name, "pi__probe__probe__add");
	});

	it("refuses Astra's schema-only tool: a schema declared, its value never answered", () => {
		// The server and worker review's probe: it compiled, and code mode failed it at run time, after its work.
		defineTool({
			name: "schema-only",
			description: "Negative typing probe.",
			parameters: obj({}),
			structuredOutputSchema: obj({ item: str() }),
			replay: "safe",
			// @ts-expect-error a successful result of a tool with a schema carries its value.
			execute: async () => ({ output: [{ type: "text", text: "done" }] }),
		});
	});

	it("lets error results and parks leave the value out", () => {
		const item = {
			name: "pi__probe__probe__add",
			description: "Adds.",
			parameters: obj({ n: int() }),
			structuredOutputSchema: obj({ item: str() }),
		};
		defineTool({ ...item, execute: async () => ({ output: [{ type: "text", text: "no" }], isError: true }) });
		defineTool({ ...item, execute: async () => ({ output: [], isError: true, structuredOutput: { item: "a" } }) });
		defineTool({
			...item,
			// @ts-expect-error an error result's value is checked against the schema too.
			execute: async () => ({ output: [], isError: true, structuredOutput: { item: 1 } }),
		});
		defineTool({
			...item,
			execute: async ({ n }) => ({ output: [], isError: n > 1, structuredOutput: { item: "a" } }),
		});
		defineTool({ ...item, execute: async () => ({ kind: "sleep", until: 1 }) });
		defineTool({ ...item, execute: async () => ({ kind: "wait", on: [], policy: "allSettled" }) });
		const mixed = defineTool({
			...item,
			execute: async ({ n }) => {
				if (n < 0) return { output: [{ type: "text", text: "negative" }], isError: true };
				if (n === 0) return { kind: "sleep", until: 1 };
				return answered({ item: String(n) });
			},
		});
		assert.equal(mixed.name, "pi__probe__probe__add");
	});

	it("checks a part's tools the same way", () => {
		const part: HarnessPart = {
			tools: [
				// @ts-expect-error a part's tool behind code mode declares what scripts get back.
				{
					name: "pi__notes__notes__list",
					description: "Lists.",
					parameters: obj({}),
					execute: async () => answer(""),
				},
				// @ts-expect-error a part's tool behind code mode answers a value on success.
				{
					name: "pi__notes__notes__read",
					description: "Reads.",
					parameters: obj({}),
					structuredOutputSchema: str(),
					execute: async () => ({ output: [] }),
				},
				{ name: "read", description: "Reads.", parameters: obj({}), direct: true, execute: async () => answer("") },
			],
		};
		assert.equal(part.tools?.length, 3);
	});
});
