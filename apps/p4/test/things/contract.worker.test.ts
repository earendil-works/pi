// The things layer's worker contract (`contract.worker.ts`, target §6), its types: `defineTool` takes `direct` and
// `scope` and infers `args` from `parameters`; a declaration without `direct` is a `CodeModeTool` and must declare
// `structuredOutputSchema`, one with `direct: true` is a `DirectTool` and need not; neither takes `deferred` or
// `callers`; a part's tools are checked the same way. The cases are type checks
// (`npm run check` fails when one breaks); each also runs, so a renamed export fails here too.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { obj, str } from "@earendil-works/p4/v1";
import type { CodeModeTool, DirectTool, HarnessPart } from "@earendil-works/p4/v1/worker/harness";
import { defineTool } from "@earendil-works/p4/v1/worker/harness";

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
			execute: async () => ({ output: [] }),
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
				{ name: "read", description: "Reads.", parameters: obj({}), direct: true, execute: async () => answer("") },
			],
		};
		assert.equal(part.tools?.length, 2);
	});
});
