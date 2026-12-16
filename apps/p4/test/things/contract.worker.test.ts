// The things layer's worker contract (`contract.worker.ts`, target §6), its types: `defineTool` takes `direct` and
// `scope` and infers `args` from `parameters`; a declaration without `direct` is a `CodeModeTool` and must declare
// `structuredOutputSchema` and answer its value on every success (error results and parks may leave it out), one with
// `direct: true` is a `DirectTool` and need not; neither takes `deferred` or `callers`; a part's tools are checked the
// same way. The cases are type checks (`npm run check` fails when one breaks); each also runs, so a renamed export
// fails here too.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	arr,
	EpochMs,
	int,
	type JsonValue,
	lit,
	nul,
	obj,
	oneOf,
	opt,
	type Schema,
	type Static,
	str,
	ThingId,
	union,
	unknown,
} from "@earendil-works/p4/v1";
import { createMcpResultSchema } from "@earendil-works/p4/v1/worker";
import type {
	CodeModeReply,
	CodeModeTool,
	DirectTool,
	HarnessPart,
	KindTool,
} from "@earendil-works/p4/v1/worker/harness";
import { answered, defineTool } from "@earendil-works/p4/v1/worker/harness";

/** A tool's answer for the cases. */
const answer = async (text: string) => ({ output: [{ type: "text" as const, text }], structuredOutput: text });

describe("defineTool", () => {
	it("takes `direct` and `scope`, and types `args` from `parameters`", () => {
		const tool = defineTool({
			name: "pi__markdown_documents__document__read",
			description: "Reads.",
			parameters: obj({ document: str() }),
			structuredOutputSchema: str(),
			scope: "main",
			execute: async ({ document }) => answer(document),
		});
		const direct = defineTool({
			name: "bash",
			description: "Runs.",
			parameters: obj({ command: str() }),
			direct: true,
			execute: async ({ command }) => answer(command),
		});
		defineTool({
			name: "pi__markdown_documents__document__edit",
			description: "Edits.",
			parameters: obj({ document: str() }),
			structuredOutputSchema: str(),
			// @ts-expect-error `args` is typed by `parameters`: there is no `page`.
			execute: async ({ page }) => answer(page),
		});
		defineTool({
			name: "pi__markdown_documents__document__edit",
			description: "Edits.",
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
			name: "pi__markdown_documents__document__read",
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
			name: "pi__markdown_documents__document__edit",
			description: "Edits.",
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
			name: "pi__markdown_documents__document__edit",
			description: "Edits.",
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

	it("refuses a tool that declares a schema and never answers its value", () => {
		// Without the type, code mode would fail the call at run time, after the tool's work.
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
					name: "pi__markdown_documents__document__edit",
					description: "Edits.",
					parameters: obj({}),
					execute: async () => answer(""),
				},
				// @ts-expect-error a part's tool behind code mode answers a value on success.
				{
					name: "pi__markdown_documents__document__read",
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

// The value an output schema types, case by case.
describe("CodeModeReply: the value an output schema types", () => {
	const base = { name: "pi__probe__probe__edit", description: "Updates.", parameters: obj({ n: int() }) };
	const item = { ...base, structuredOutputSchema: obj({ item: str() }) };
	const optItem = { ...base, structuredOutputSchema: obj({ item: opt(str()) }) };
	const row = obj({ next: opt(str()) });
	const empty = { ...base, structuredOutputSchema: obj({}) };
	const tag = {
		...base,
		structuredOutputSchema: union([obj({ kind: lit("a"), a: str() }), obj({ kind: lit("b"), b: int() })]),
	};
	const state = union([obj({ kind: lit("found"), n: int() }), obj({ kind: lit("missing") })]);

	it("refuses a missing value in every form a success takes", () => {
		// @ts-expect-error no value
		defineTool({ ...item, execute: async () => ({}) });
		// @ts-expect-error `undefined` is no value
		defineTool({ ...item, execute: async () => ({ structuredOutput: undefined }) });
		// @ts-expect-error one branch without it
		defineTool({ ...item, execute: async ({ n }) => (n ? answered({ item: "str" }) : { output: [] }) });
		defineTool({
			...item,
			// @ts-expect-error a boolean `isError` with the value left out when it is false
			execute: async ({ n }) => ({ isError: n > 0, structuredOutput: n > 0 ? undefined : { item: "str" } }),
		});
		defineTool({
			...item,
			// @ts-expect-error a park and an error don't excuse the success that leaves it out
			execute: async ({ n }) => {
				if (n > 5) return { kind: "sleep", until: 1 };
				if (n > 0) return { isError: true };
				return { output: [] };
			},
		});
		// @ts-expect-error `isError: undefined` is a success
		defineTool({ ...item, execute: async () => ({ isError: undefined }) });
		// @ts-expect-error `direct: undefined` is behind code mode
		defineTool({ ...item, direct: undefined, execute: async () => answered(42) });
	});

	it("refuses a scalar or an array where the schema answers an object, also an empty or all-optional one", () => {
		// @ts-expect-error even `Static` on its own refuses a number here
		const noRow: Static<typeof row> = 42;
		// @ts-expect-error a number is not an object
		defineTool({ ...base, structuredOutputSchema: row, execute: async () => ({ structuredOutput: 42 }) });
		// @ts-expect-error nor is an array
		defineTool({ ...base, structuredOutputSchema: row, execute: async () => answered([]) });
		// @ts-expect-error no row is a number
		defineTool({ ...base, structuredOutputSchema: arr(row), execute: async () => answered([42]) });
		// @ts-expect-error a change answers an empty object, not text
		defineTool({ ...empty, execute: async () => answered("done") });
		// @ts-expect-error nor an array
		defineTool({ ...empty, execute: async () => answered([1]) });
		// @ts-expect-error an error's value has the schema's shape too
		defineTool({ ...empty, execute: async () => ({ isError: true, structuredOutput: 1 }) });
		// @ts-expect-error a wrong optional field
		defineTool({ ...optItem, execute: async () => answered({ item: 1 }) });
		// @ts-expect-error text for an all-optional object
		defineTool({ ...optItem, execute: async () => answered("bad") });
		// @ts-expect-error an optional field is absent, not `undefined`
		defineTool({ ...optItem, execute: async () => answered({ item: undefined }) });
		// @ts-expect-error a number for an all-optional object
		defineTool({ ...optItem, execute: async () => ({ structuredOutput: 42 }) });
		// @ts-expect-error an array for an all-optional object
		defineTool({ ...optItem, execute: async () => ({ structuredOutput: ["bad"] }) });
		// @ts-expect-error a value of another object type
		defineTool({ ...base, structuredOutputSchema: obj({ item: str() }), execute: async () => answered([]) });
		// @ts-expect-error a string has a `length`, and is still no object
		defineTool({ ...base, structuredOutputSchema: obj({ length: int() }), execute: async () => answered("bad") });
		defineTool({
			...base,
			structuredOutputSchema: arr(optItem.structuredOutputSchema),
			// @ts-expect-error all-optional objects in an array
			execute: async () => answered([42]),
		});
		defineTool({
			...base,
			structuredOutputSchema: obj({ data: optItem.structuredOutputSchema }),
			// @ts-expect-error an all-optional object nested in the value
			execute: async () => answered({ data: 42 }),
		});
		// @ts-expect-error `Static` alone: text for an all-optional object
		const po: Static<typeof optItem.structuredOutputSchema> = "bad";
		defineTool({ ...base, structuredOutputSchema: row, execute: async () => answered({}) });
		defineTool({ ...base, structuredOutputSchema: row, execute: async () => answered({ next: "page2" }) });
		defineTool({ ...optItem, execute: async () => answered({}) });
		defineTool({ ...empty, execute: async () => answered({}) });
		assert.deepEqual([noRow, po], [42, "bad"]);
	});

	it("leaves an empty object nested in the value to TypeScript: it takes anything but null and undefined", () => {
		// The limit harness.md states: only the value's own object type is held to a JSON object; Durable refuses
		// `{ data: 42 }` at run time.
		defineTool({
			...base,
			structuredOutputSchema: obj({ data: obj({}) }),
			execute: async () => answered({ data: 42 }),
		});
	});

	it("keeps a tagged answer's tags through `answered`, and in a plain literal with `as const`", () => {
		defineTool({ ...base, structuredOutputSchema: state, execute: async () => answered({ kind: "missing" }) });
		defineTool({
			...base,
			structuredOutputSchema: state,
			execute: async ({ n }) => (n ? answered({ kind: "found", n }) : answered({ kind: "missing" })),
		});
		defineTool({
			...base,
			structuredOutputSchema: state,
			execute: async () => ({ structuredOutput: { kind: "missing" as const } }),
		});
		defineTool({
			...base,
			structuredOutputSchema: state,
			// @ts-expect-error a plain literal's tag widens to `string`: `as const`, or `answered`
			execute: async () => ({ structuredOutput: { kind: "missing" } }),
		});
		defineTool({ ...tag, execute: async () => answered({ kind: "a", a: "ok" }) });
		defineTool({
			...tag,
			execute: async ({ n }) => (n ? answered({ kind: "a", a: "ok" }) : answered({ kind: "b", b: 1 })),
		});
		defineTool({ ...tag, execute: async () => ({ structuredOutput: { kind: "a" as const, a: "ok" } }) });
		defineTool({
			...tag,
			execute: async () => ({ isError: true, structuredOutput: { kind: "a" as const, a: "ok" } }),
		});
		defineTool({
			...base,
			structuredOutputSchema: arr(tag.structuredOutputSchema),
			execute: async () => answered([{ kind: "a", a: "ok" }]),
		});
		defineTool({
			...base,
			structuredOutputSchema: obj({ kind: lit("a") }),
			execute: async () => answered({ kind: "a" }),
		});
		defineTool({
			...base,
			structuredOutputSchema: obj({ kind: oneOf("a", "b") }),
			execute: async () => ({ structuredOutput: { kind: "a" as const } }),
		});
		defineTool({
			...base,
			structuredOutputSchema: lit("a"),
			execute: async () => ({ structuredOutput: "a" as const }),
		});
		defineTool({
			...base,
			structuredOutputSchema: obj({ done: lit(true) }),
			execute: async () => answered({ done: true }),
		});
		defineTool({ ...base, structuredOutputSchema: oneOf("ok", "no"), execute: async () => answered("ok") });
		// @ts-expect-error a tag with the other member's fields
		defineTool({ ...tag, execute: async () => answered({ kind: "a", b: 1 }) });
		defineTool({
			...base,
			structuredOutputSchema: arr(tag.structuredOutputSchema),
			// @ts-expect-error the same inside an array
			execute: async () => answered([{ kind: "b", a: "ok" }]),
		});
		// @ts-expect-error a literal the schema doesn't list
		defineTool({ ...base, structuredOutputSchema: oneOf("ok", "no"), execute: async () => answered("bad") });
	});

	it("takes any JSON for a schema without a static type (an MCP server's, `unknown()`, `any`), never none", () => {
		const mcp = { ...base, structuredOutputSchema: createMcpResultSchema(undefined) };
		const dynamic = { ...base, structuredOutputSchema: unknown() };
		// biome-ignore lint/suspicious/noExplicitAny: the case is a schema typed `any`.
		const anySchema: any = str();
		defineTool({
			...base,
			structuredOutputSchema: anySchema,
			// @ts-expect-error an `any` schema still needs a value
			execute: async () => ({ structuredOutput: undefined }),
		});
		// @ts-expect-error no value
		defineTool({ ...base, structuredOutputSchema: anySchema, execute: async () => ({}) });
		// @ts-expect-error no value
		defineTool({ ...dynamic, execute: async () => ({}) });
		// @ts-expect-error no value
		defineTool({ ...mcp, execute: async () => ({}) });
		// @ts-expect-error a `Date` is no JSON
		defineTool({ ...mcp, execute: async () => ({ structuredOutput: new Date() }) });
		// @ts-expect-error a number is neither text nor null
		defineTool({ ...base, structuredOutputSchema: union([str(), nul()]), execute: async () => answered(123) });
		defineTool({ ...base, structuredOutputSchema: union([str(), nul()]), execute: async () => answered(null) });
		defineTool({
			...base,
			structuredOutputSchema: obj({ item: unknown() }),
			execute: async () => answered({ item: "ok" }),
		});
		defineTool({ ...mcp, execute: async ({ n }) => ({ isError: n > 0, structuredOutput: { content: [] } }) });
	});

	it("takes error results and boolean `isError` with a value", () => {
		defineTool({ ...item, execute: async ({ n }) => (n ? { isError: true } : answered({ item: "ok" })) });
		defineTool({ ...item, execute: async () => ({ output: [], isError: true }) });
		defineTool({ ...item, execute: async ({ n }) => ({ isError: !!n, structuredOutput: { item: "ok" } }) });
		defineTool({ ...item, execute: async ({ n }) => ({ isError: !!n, ...answered({ item: "ok" }) }) });
	});

	it("checks the value in a part's tools and in the recipe's import (`/v1/worker/harness`)", () => {
		const part: HarnessPart = {
			// @ts-expect-error a part's tool with a wrong value
			tools: [defineTool({ ...item, execute: async () => answered({ item: 1 }) })],
		};
		const tally = { ...base, structuredOutputSchema: obj({ count: int() }) };
		// @ts-expect-error the recipe's `defineTool` catches a bad value
		defineTool({ ...tally, execute: async () => answered({ count: "oops" }) });
		const add: KindTool = defineTool({ ...tally, execute: async () => answered({ count: 1 }) });
		assert.deepEqual([part.tools?.length, add.name], [1, base.name]);
	});

	it("types each member of a union as JSON: branded scalars, arrays and objects", () => {
		const row = obj({ name: str() });
		const rowsOrError = union([arr(row), obj({ error: str() })]);
		const all = { ...base, structuredOutputSchema: rowsOrError };
		const list: KindTool = defineTool({ ...all, execute: async () => answered([{ name: "ok" }]) });
		const err: KindTool = defineTool({ ...all, execute: async () => answered({ error: "none" }) });
		const either: KindTool = defineTool({
			...all,
			execute: async ({ n }) => (n ? answered([{ name: "ok" }]) : answered({ error: "none" })),
		});
		// @ts-expect-error a wrong array element
		defineTool({ ...all, execute: async () => answered([{ name: 3 }]) });
		const itemOrTexts = { ...base, structuredOutputSchema: union([obj({ item: str() }), arr(str())]) };
		defineTool({ ...itemOrTexts, execute: async () => answered(["x"]) });
		defineTool({ ...itemOrTexts, execute: async () => answered({ item: "a" }) });
		// @ts-expect-error neither an object nor an array of text
		defineTool({ ...itemOrTexts, execute: async () => answered(42) });
		// @ts-expect-error an array of numbers
		defineTool({ ...itemOrTexts, execute: async () => answered([1]) });
		const maybeEmpty = { ...base, structuredOutputSchema: union([obj({}), nul()]) };
		defineTool({ ...maybeEmpty, execute: async () => answered(null) });
		defineTool({ ...maybeEmpty, execute: async () => answered({}) });
		// @ts-expect-error a nullable empty object is not a number
		defineTool({ ...maybeEmpty, execute: async () => answered(123) });
		// @ts-expect-error nor text
		defineTool({ ...maybeEmpty, execute: async () => answered("oops") });
		defineTool({
			...base,
			structuredOutputSchema: union([obj({ length: int() }), nul()]),
			// @ts-expect-error an object or null is still not a string with a length
			execute: async () => answered("oops"),
		});
		const thing = "t1" as ThingId;
		const at = 1 as EpochMs;
		const byId: KindTool = defineTool({
			...base,
			structuredOutputSchema: ThingId,
			execute: async () => answered(thing),
		});
		const byTime: KindTool = defineTool({
			...base,
			structuredOutputSchema: EpochMs,
			execute: async () => answered(at),
		});
		// @ts-expect-error raw text is no `ThingId`
		defineTool({ ...base, structuredOutputSchema: ThingId, execute: async () => answered("thing") });
		const values = { ...base, structuredOutputSchema: arr(unknown()) };
		const many: KindTool = defineTool({ ...values, execute: async () => answered([1, "yes", null]) });
		// @ts-expect-error a `Date` is no JSON
		defineTool({ ...values, execute: async () => ({ structuredOutput: [new Date()] }) });
		const mixed = { ...base, structuredOutputSchema: union([obj({ data: unknown() }), nul()]) };
		const objectOrNull: KindTool = defineTool({ ...mixed, execute: async () => answered({ data: 1 }) });
		// @ts-expect-error a nullable object of `unknown()` is still JSON
		defineTool({ ...mixed, execute: async () => ({ structuredOutput: { data: new Date() } }) });
		assert.equal(
			[list, err, either, byId, byTime, many, objectOrNull].every((tool) => tool.name === base.name),
			true,
		);
	});

	it("lets a generic adapter build a `CodeModeTool`, its own parameters typed by the schema", () => {
		// An adapter generic over the value builds the tool as a `CodeModeTool` (any JSON value): its own signature
		// ties the value to the schema for its callers. `defineTool` can't check a generic value against the schema's
		// object type (a JSON object or not depends on `T`).
		// `NoInfer` on the whole callback: the schema alone decides `T`, so a callback can't widen it (a wrong tag).
		function readTool<T extends JsonValue>(schema: Schema<T>, read: NoInfer<() => T>): CodeModeTool {
			return { ...base, structuredOutputSchema: schema, execute: async () => answered(read()) };
		}
		function replyTool<T extends JsonValue>(
			schema: Schema<T>,
			reply: NoInfer<() => Promise<CodeModeReply<T>>>,
		): CodeModeTool {
			return { ...base, structuredOutputSchema: schema, execute: reply };
		}
		function definedTool<T extends JsonValue>(schema: Schema<T>, read: () => T) {
			// @ts-expect-error `defineTool` over a generic value: build a `CodeModeTool` as above
			return defineTool({ ...base, structuredOutputSchema: schema, execute: async () => answered(read()) });
		}
		readTool(obj({ item: str() }), () => ({ item: "a" }));
		readTool(lit("ok"), () => "ok");
		readTool(obj({ kind: lit("ok") }), () => ({ kind: "ok" }));
		// @ts-expect-error the adapter's own parameters check its callers' values
		readTool(obj({ item: str() }), () => ({ item: 1 }));
		// @ts-expect-error a literal the schema doesn't give
		readTool(lit("ok"), () => "no");
		// @ts-expect-error a scalar of another type
		readTool(str(), () => 1);
		// @ts-expect-error a wrong tag
		readTool(obj({ kind: lit("ok") }), () => ({ kind: "no" }));
		replyTool(str(), async () => answered("a"));
		// @ts-expect-error a reply's literal the schema doesn't give
		replyTool(lit("ok"), async () => answered("no"));
		assert.equal(typeof definedTool, "function");
	});
});
