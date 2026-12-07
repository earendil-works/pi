// The session's code mode (`codemode.ts`, target §6, the harness's first own extension): kind tools are behind it, out
// of the model's list, found with `searchTools` and `describeNamespace` (`api()` answers from the same catalog) and
// called from scripts, the namespace listed also while nothing is held; a direct tool is offered and callable from
// scripts; values reach scripts as values, a text-only tool's as a string, its failure as a rejection; no `models.*`;
// each script runs in a worker thread of its own, none before the first script, gone once it ended; a tick taken back
// mid-script refuses the next call and changes no offered tool or system entry; a script survives a reload of the
// harness by replay (finished calls not run again, a safe one cut off run again, an unsafe one `interrupted`), also
// while it waits on a parked nested call, which holds its invocation; a computing script blocks no other conversation,
// Stop ends it at once, `timeout_ms` at its deadline, the heap cap with an out-of-memory error; a changed heap cap ends
// an interrupted script ("the sandbox changed"); the sandbox and the harness are collected after close. The notes tools
// run through code mode on the notes plugin's real part (`kindServer`: real references, held as the session's worker)
// installed as the harness installs it.

import assert from "node:assert/strict";
import diagnostics from "node:diagnostics_channel";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { Worker } from "node:worker_threads";
import {
	agentKind,
	agentTool,
	type Context,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	invalid,
	obj,
	plugin,
	str,
	untilAborted,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	CodemodeSandbox,
	type CodemodeSandboxBase,
	type ConversationId,
	createModels,
	createRegistry,
	defineExtension,
	defineTool,
	type Extension,
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	Harness,
	type HarnessPart,
	type HarnessTool,
	type HeldThing,
	hook,
	type OpenHarness,
	ROOT_CONVERSATION_ID,
	type TaskId,
	ToolTask,
	thingTools,
} from "@earendil-works/p4/v1/worker";
import { defineSignal, MemoryStorage, type Storage } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { collected, eventually } from "../../../test/until.ts";
import { NotesKind } from "../../notes/contract.ts";
import notesServer from "../../notes/server.ts";
import { kindServer } from "../../things/test/kind-server.ts";
import { CODEMODE_HEAP_BYTES, sessionCodemode, workerSandbox } from "../codemode.ts";
import { installedTool } from "../installed-tool.ts";
import {
	FAUX,
	HARNESS,
	type HarnessWorld,
	harnessWorld,
	holdingOf,
	ModelProviderKind,
	PROVIDER,
	partFacet,
	SENDER,
	SETTINGS,
} from "./world.ts";

const testNames = plugin("test");

let world: HarnessWorld | undefined;

afterEach(async () => {
	await world?.close(context);
	world = undefined;
});

/** The test kind: shelves of books, in its namespace `test__shelf`. */
const Shelf = testNames.thing("shelf", { version: 1, ticks: {}, input: obj({}) });

/** The shelf kind's namespace's line. */
const DESCRIPTION = "Shelves of books.";

/** A held shelf (the part reads only that one is held). */
const SHELF = { thing: "shelf-1" } as unknown as HeldThing;

/** A text answer that is also the value for scripts (a tool with a `str()` schema). */
const said = (text: string) => ({ output: [{ type: "text" as const, text }], structuredOutput: text });

/** A world holding a shelf (or none), whose shelf part gives `tools` (a function of the held shelves). */
async function shelfWorld(
	tools: (shelves: readonly HeldThing[]) => readonly HarnessTool[],
	shelves: readonly HeldThing[] = [SHELF],
): Promise<HarnessWorld> {
	world = await harnessWorld(context, {
		holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Shelf.name]: shelves }),
		settings: SETTINGS,
		facets: [partFacet("test.shelf", Shelf, (things) => ({ description: DESCRIPTION, tools: tools(things) }))],
	});
	return world;
}

/** A shelf tool behind code mode answering `text`. */
const listTool = defineTool({
	name: "test__shelf__list",
	description: "Lists the shelf's books.",
	parameters: obj({}),
	structuredOutputSchema: obj({ books: str() }),
	replay: "safe",
	execute: async () => ({ output: [{ type: "text", text: "dune" }], structuredOutput: { books: "dune" } }),
});

/** A direct shelf tool: offered to the model, callable from scripts. */
const peekTool = defineTool({
	name: "shelf__peek",
	description: "Peeks at the shelf.",
	parameters: obj({}),
	structuredOutputSchema: obj({ top: str() }),
	direct: true,
	execute: async () => ({ output: [{ type: "text", text: "top: dune" }], structuredOutput: { top: "dune" } }),
});

/** The model's turn that runs `code` as a script. */
const scripted = (code: string) =>
	fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" });

/** The model's final answer. */
const answer = (text: string) => fauxAssistantMessage([fauxText(text)]);

/** Submits `text` to the main conversation; its submission's id. */
const submit = (harness: OpenHarness, text: string, requestId: string) =>
	harness.submit(undefined, { text, requestId, author: SENDER }, context);

/** Submits `text` and waits until it is answered; its status. */
async function ask(harness: OpenHarness, text: string, requestId: string): Promise<string> {
	const id = await submit(harness, text, requestId);
	return (await (await harness.durable.submission(id, context))!.wait(context)).status;
}

/** A tool result as the model got it. */
type Result = { readonly tool: string; readonly isError: boolean; readonly text: string };

/** The tool results of `conversation` (the main one by default), in order. */
async function results(durable: Harness, conversation: ConversationId = ROOT_CONVERSATION_ID): Promise<Result[]> {
	const { messages } = await (await durable.conversation(conversation, context))!.context(context);
	return messages.flatMap((message) =>
		message.role === "toolResult"
			? [
					{
						tool: message.toolName,
						isError: message.isError,
						text: message.content.map((part) => (part.type === "text" ? part.text : "")).join(""),
					},
				]
			: [],
	);
}

/** The last code-mode result's text. */
async function scriptResult(durable: Harness): Promise<Result> {
	const found = (await results(durable)).filter(({ tool }) => tool === "codemode").at(-1);
	assert.ok(found !== undefined, "no codemode result");
	return found;
}

/** The code-mode section of the main conversation's system prompt, as the model got it. */
async function codemodeSection(durable: Harness): Promise<string> {
	const { messages } = await (await durable.conversation(ROOT_CONVERSATION_ID, context))!.context(context);
	const system = messages.find((message) => message.role === "system");
	assert.ok(system?.role === "system");
	const section = system.sections?.codemode;
	assert.ok(typeof section === "string", "no codemode section");
	return section;
}

/** A promise and its resolver: a gate a tool waits on, or a mark that it entered. */
const gate = () => Promise.withResolvers<void>();

describe("kind tools behind code mode", () => {
	it("keeps a kind tool out of the model's list, callable from scripts (also as `tools.shelf.list`) and found in its namespace", async () => {
		const harness = await (await shelfWorld(() => [listTool])).harness(context);
		FAUX.setResponses([
			scripted(
				[
					'const found = await searchTools("books on the shelf");',
					'const namespace = await describeNamespace("test__shelf");',
					"const listed = await tools.test__shelf__list({});",
					"const nested = await tools.test.shelf.list({});",
					"return { found: found.map((tool) => tool.name), tools: namespace.tools, books: listed.books, nested: nested.books };",
				].join("\n"),
			),
			answer("ok"),
		]);
		assert.equal(await ask(harness, "list", "r-list"), "done");
		const agent = await (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!.agent(context);
		assert.deepEqual(
			agent.tools.map(({ name }) => name),
			["codemode"],
		);
		assert.ok(agent.callable.some(({ name }) => name === "test__shelf__list"));
		const result = await scriptResult(harness.durable);
		assert.equal(result.isError, false, result.text);
		assert.match(
			result.text,
			/"found":\["test__shelf__list"\],"tools":\["test__shelf__list"\],"books":"dune","nested":"dune"/,
		);
		const section = await codemodeSection(harness.durable);
		assert.match(section, /\n- test__shelf: Shelves of books\.\n?/);
		assert.doesNotMatch(section, /test__shelf__list/);
	});

	it("blocks a kind tool's call by its declaration's hook with no thing of the kind held (Opus M2 e)", async () => {
		const Board = testNames.thing("board", { version: 1, ticks: {}, input: obj({}) });
		const read = defineTool({
			name: "read",
			description: "Reads a board.",
			parameters: obj({}),
			structuredOutputSchema: str(),
			execute: async () => said("read"),
		});
		const guard = hook(ToolTask, {
			beforeTool: (call) =>
				call.name === agentTool(Board.name, "read") ? { block: "boards are guarded" } : undefined,
		});
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER] }),
			settings: SETTINGS,
			facets: [
				{
					name: "test.board",
					facet: defineFacet((_host, self) =>
						thingTools(self, Board, { description: "Boards.", tools: () => [read], hooks: [guard] }),
					),
				},
			],
		});
		const harness = await world.harness(context);
		FAUX.setResponses([
			scripted(
				"try { return await tools.test__board__read({}); } catch (error) { return 'refused: ' + error.message; }",
			),
			answer("ok"),
		]);
		assert.equal(await ask(harness, "read", "r-guarded"), "done");
		assert.match((await scriptResult(harness.durable)).text, /refused: .*boards are guarded/);
	});

	it("lets a script call a kind's tool by its dotted name: tools.test.board.read() is test__board__read", async () => {
		const Board = testNames.thing("board", { version: 1, ticks: {}, input: obj({}) });
		const read = defineTool({
			name: "read",
			description: "Reads a board.",
			parameters: obj({}),
			structuredOutputSchema: str(),
			execute: async () => said("cards"),
		});
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER] }),
			settings: SETTINGS,
			facets: [
				{
					name: "test.board",
					facet: defineFacet((_host, self) =>
						thingTools(self, Board, { description: "Boards.", tools: () => [read] }),
					),
				},
			],
		});
		const harness = await world.harness(context);
		FAUX.setResponses([
			scripted("return [await tools.test.board.read({}), await tools.test__board__read({})];"),
			answer("ok"),
		]);
		assert.equal(await ask(harness, "read", "r-dotted"), "done");
		const result = await scriptResult(harness.durable);
		assert.equal(result.isError, false, result.text);
		assert.match(result.text, /\["cards","cards"\]/);
		assert.match(await codemodeSection(harness.durable), /\n- test__board: Boards\.\n?/);
	});

	it("lists the namespace also while nothing of the kind is held", async () => {
		const harness = await (await shelfWorld((shelves) => (shelves.length > 0 ? [listTool] : []), [])).harness(
			context,
		);
		FAUX.setResponses([answer("ok")]);
		assert.equal(await ask(harness, "hi", "r-none"), "done");
		assert.match(await codemodeSection(harness.durable), /\n- test__shelf: Shelves of books\.\n?/);
	});

	it("leaves a kind tool without a namespace unnamed in the section: it is deferred, found with api()", async () => {
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Shelf.name]: [SHELF] }),
			settings: SETTINGS,
			facets: [partFacet("test.shelf", Shelf, () => ({ tools: [listTool] }))],
		});
		const harness = await world.harness(context);
		FAUX.setResponses([answer("ok")]);
		assert.equal(await ask(harness, "hi", "r-bare"), "done");
		// Deferred: scripts find it with api(), the section does not name it (only the things plugin's own namespace).
		assert.equal(
			await codemodeSection(harness.durable),
			'<codemode>\nNamespaces of tools scripts can call; a namespace is not a tool, api("<namespace>") shows its tools:\n' +
				"- p4__things__workspace: What you can reach: things here and from above, and the workspaces you have a role in.\n" +
				"</codemode>",
		);
	});

	it("offers a direct tool to the model, leaves it out of the section, and lets scripts call it", async () => {
		const harness = await (await shelfWorld(() => [peekTool])).harness(context);
		FAUX.setResponses([
			fauxAssistantMessage([fauxToolCall("shelf__peek", {})], { stopReason: "toolUse" }),
			scripted("const peeked = await tools.shelf__peek({}); return typeof peeked === 'object' && peeked.top;"),
			answer("ok"),
		]);
		assert.equal(await ask(harness, "peek", "r-peek"), "done");
		const agent = await (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!.agent(context);
		assert.deepEqual(agent.tools.map(({ name }) => name).sort(), ["codemode", "shelf__peek"]);
		// The model knows the tool from its own list; the section says only what a script gets from it.
		const section = await codemodeSection(harness.durable);
		assert.match(
			section,
			/\nIn scripts, the tools you are offered resolve to text, except: `tools\.shelf__peek\(\)` to `\{ top \}`\.\n/,
		);
		assert.equal(section.match(/shelf__peek/g)?.length, 1);
		const [model, script] = await results(harness.durable);
		// The model reads the tool's output as text; the script gets its value.
		assert.deepEqual([model!.tool, model!.text], ["shelf__peek", "top: dune"]);
		assert.match(script!.text, /\bdune\b/);
		assert.doesNotMatch(script!.text, /top: dune/);
	});

	it("gives scripts a text-only tool's answer as a string, a thrown or returned failure as a rejection with its text", async () => {
		const text = defineTool({
			name: "test__shelf__text",
			description: "Reads a shelf's label.",
			parameters: obj({ shelf: str() }),
			structuredOutputSchema: str(),
			execute: async ({ shelf }) => {
				if (shelf === "attic") throw invalid("args", `shelf: no shelf ${shelf}`);
				// An error result as an MCP tool's: its text, no `structuredOutput` (that is for success only).
				if (shelf === "locked") return { output: [{ type: "text", text: "permission denied" }], isError: true };
				return said("Fiction");
			},
		});
		const harness = await (await shelfWorld(() => [text])).harness(context);
		FAUX.setResponses([
			scripted(
				[
					'const label = await tools.test__shelf__text({ shelf: "top" });',
					"let failed;",
					'try { await tools.test__shelf__text({ shelf: "attic" }); } catch (error) { failed = error.message; }',
					"let denied;",
					'try { denied = "resolved: " + (await tools.test__shelf__text({ shelf: "locked" })); }',
					'catch (error) { denied = "rejected: " + error.message; }',
					"return { label: typeof label === 'string' ? label : 'not a string', failed, denied };",
				].join("\n"),
			),
			answer("ok"),
		]);
		assert.equal(await ask(harness, "label", "r-text"), "done");
		const agent = await (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!.agent(context);
		assert.ok(!agent.tools.some(({ name }) => name === "test__shelf__text"));
		// Opus S1, review round 1: a str() tool's error result carrying its text as `structuredOutput` resolved.
		assert.match(
			(await scriptResult(harness.durable)).text,
			/"label":"Fiction","failed":"shelf: no shelf attic","denied":"rejected: permission denied"/,
		);
	});

	it("gives scripts no `models.*` and the agent no `pi.codemode.*` tool", async () => {
		const harness = await (await shelfWorld(() => [listTool])).harness(context);
		FAUX.setResponses([scripted("return typeof models;"), answer("ok")]);
		assert.equal(await ask(harness, "models", "r-models"), "done");
		const agent = await (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!.agent(context);
		const codemode = agent.tools.find(({ name }) => name === "codemode")!;
		assert.doesNotMatch(codemode.description, /models\./);
		assert.ok(!agent.callable.some(({ name }) => name.startsWith("pi.codemode.")));
		assert.match((await scriptResult(harness.durable)).text, /\bundefined\b/);
	});
});

describe("a script's worker thread", () => {
	it("starts none before the first script, one per script, each gone once its script ended", async () => {
		const threads = watchThreads();
		try {
			const harness = await (await shelfWorld(() => [listTool])).harness(context);
			FAUX.setResponses([answer("plain")]);
			assert.equal(await ask(harness, "hi", "r-idle"), "done");
			assert.equal(threads.exits.length, 0, "an idle harness and a turn without a script started a thread");
			FAUX.setResponses([scripted("return 1;"), scripted("return 2;"), answer("ok")]);
			assert.equal(await ask(harness, "two", "r-two"), "done");
			assert.equal(threads.exits.length, 2);
			await Promise.all(threads.exits);
		} finally {
			threads.stop();
		}
	});
});

describe("a tick taken back mid-script", () => {
	it("refuses the next call, keeps what earlier ones did, and changes no offered tool or system entry", async () => {
		const added: string[] = [];
		const waiting = gate();
		const entered = gate();
		const add = defineTool({
			name: "test__shelf__add",
			description: "Adds a book.",
			parameters: obj({ title: str() }),
			structuredOutputSchema: str(),
			execute: async ({ title }) => {
				added.push(title);
				return said(title);
			},
		});
		const wait = defineTool({
			name: "test__shelf__wait",
			description: "Waits.",
			parameters: obj({}),
			structuredOutputSchema: str(),
			execute: async () => {
				entered.resolve();
				await waiting.promise;
				return said("go");
			},
		});
		const w = await shelfWorld((shelves) => [wait, ...(shelves.length > 0 ? [add] : [])]);
		const harness = await w.harness(context);
		FAUX.setResponses([
			scripted(
				[
					'await tools.test__shelf__add({ title: "Eggs" });',
					"await tools.test__shelf__wait({});",
					'try { await tools.test__shelf__add({ title: "Coffee" }); return "added"; }',
					'catch (error) { return "refused: " + error.message; }',
				].join("\n"),
			),
			answer("ok"),
		]);
		const id = await submit(harness, "shop", "r-tick");
		await entered.promise;
		const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
		const offered = (await root.agent(context)).tools.map(({ name }) => name);
		w.hold(holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Shelf.name]: [] }));
		await eventually(
			() => root.agent(context),
			({ callable }) => !callable.some(({ name }) => name === "test__shelf__add"),
		);
		waiting.resolve();
		assert.equal((await (await harness.durable.submission(id, context))!.wait(context)).status, "done");
		assert.match((await scriptResult(harness.durable)).text, /refused: .*test__shelf__add/);
		assert.deepEqual(added, ["Eggs"]);
		assert.deepEqual(
			(await root.agent(context)).tools.map(({ name }) => name),
			offered,
		);
		const { entries } = await root.context(context);
		assert.equal(entries.filter(({ kind }) => kind === "pi.system").length, 1);
	});
});

describe("a script across a reload of the harness", () => {
	it("resumes: finished calls are not run again, a safe call cut off runs again, an unsafe one is interrupted", async () => {
		const runs = { count: 0, poke: 0, slow: 0 };
		const poking = gate();
		const slowing = gate();
		/** A call that stops only when its invocation is signalled (the harness closes). */
		const blocked = async (entered: PromiseWithResolvers<void>, ctx: Context) => {
			entered.resolve();
			await untilAborted(ctx);
			throw new Error("closed");
		};
		const tools = [
			defineTool({
				name: "test__shelf__count",
				description: "Counts.",
				parameters: obj({}),
				structuredOutputSchema: str(),
				execute: async () => said(`count ${++runs.count}`),
			}),
			defineTool({
				name: "test__shelf__poke",
				description: "Pokes, once (not safe to replay).",
				parameters: obj({}),
				structuredOutputSchema: str(),
				execute: async (_args, _api, ctx) => {
					runs.poke++;
					return blocked(poking, ctx);
				},
			}),
			defineTool({
				name: "test__shelf__slow",
				description: "Reads slowly (safe to replay).",
				parameters: obj({}),
				structuredOutputSchema: str(),
				replay: "safe",
				execute: async (_args, _api, ctx) => {
					if (++runs.slow === 1) return blocked(slowing, ctx);
					return said("slow done");
				},
			}),
		];
		const w = await shelfWorld(() => tools);
		const before = await w.harness(context);
		FAUX.setResponses([
			scripted(
				[
					"const counted = await tools.test__shelf__count({});",
					"const [poked, slow] = await Promise.allSettled([tools.test__shelf__poke({}), tools.test__shelf__slow({})]);",
					"return { counted, poked: poked.status === 'rejected' ? 'rejected: ' + poked.reason.message : poked.value,",
					"  slow: slow.value };",
				].join("\n"),
			),
			answer("ok"),
		]);
		const id = await submit(before, "go", "r-replay");
		await Promise.all([poking.promise, slowing.promise]);
		await w.reload(HARNESS.name, context);
		const after = await waitForHarness(w, before);
		assert.equal((await (await after.durable.submission(id, context))!.wait(context)).status, "done");
		const result = await scriptResult(after.durable);
		assert.match(result.text, /"counted":"count 1","poked":"rejected: .*interrupted.*","slow":"slow done"/i);
		assert.deepEqual(runs, { count: 1, poke: 1, slow: 2 });
	});
});

/** The signal a parked shelf call waits for. */
const Go = defineSignal({ name: "test.go", version: 1, schema: obj({ word: str() }) });

describe("a script waiting on a parked nested call", () => {
	/** A tool that parks until `Go` is delivered to it, as a gate does; `taskId` is the parked call's task. */
	const parked = () => {
		const at: { taskId?: TaskId; entered: PromiseWithResolvers<void> } = { entered: gate() };
		const tool = defineTool({
			name: "test__shelf__hold",
			description: "Waits for a word.",
			parameters: obj({}),
			structuredOutputSchema: str(),
			replay: "safe",
			execute: async (_args, api, ctx) => {
				const signal = await api.readSignal(Go, "go", ctx);
				if (signal?.kind === "value") return said(signal.value.word);
				at.taskId = api.taskId;
				at.entered.resolve();
				return { kind: "sleep", signals: [Go.key("go")] };
			},
		});
		return { at, tool };
	};

	it("holds its invocation while the call is parked, and gets the value once it is delivered", async () => {
		const { at, tool } = parked();
		const harness = await (await shelfWorld(() => [tool])).harness(context);
		FAUX.setResponses([scripted("return await tools.test__shelf__hold({});"), answer("ok")]);
		const id = await submit(harness, "wait", "r-park");
		await at.entered.promise;
		await eventually(
			() => harness.durable.inspect(context),
			({ tasks }) => tasks.some(isSleeping),
		);
		// The script awaits the parked call: its invocation stays, so the session stays up (#12026 item 1).
		assert.equal(harness.durable.wake().active, true);
		assert.equal(await harness.durable.signal(at.taskId!, Go, "go", { word: "hello" }, context), "delivered");
		assert.equal((await (await harness.durable.submission(id, context))!.wait(context)).status, "done");
		assert.match((await scriptResult(harness.durable)).text, /\bhello\b/);
	});

	it("replays to the waiting call after a reload and still gets the value", async () => {
		const { at, tool } = parked();
		const w = await shelfWorld(() => [tool]);
		const before = await w.harness(context);
		FAUX.setResponses([scripted("return await tools.test__shelf__hold({});"), answer("ok")]);
		const id = await submit(before, "wait", "r-park-reload");
		await at.entered.promise;
		await eventually(
			() => before.durable.inspect(context),
			({ tasks }) => tasks.some(isSleeping),
		);
		const parkedTask = at.taskId!;
		await w.reload(HARNESS.name, context);
		const after = await waitForHarness(w, before);
		await eventually(
			() => after.durable.wake(),
			({ active }) => active,
		);
		assert.equal(await after.durable.signal(parkedTask, Go, "go", { word: "again" }, context), "delivered");
		assert.equal((await (await after.durable.submission(id, context))!.wait(context)).status, "done");
		assert.match((await scriptResult(after.durable)).text, /\bagain\b/);
	});
});

describe("limits", () => {
	it("keeps a computing script off the session's thread: another conversation answers, Stop ends its thread", async (t) => {
		const threads = watchThreads();
		t.after(() => threads.stop());
		const harness = await (await shelfWorld(() => [listTool])).harness(context);
		FAUX.setResponses([scripted("for (;;) {}")]);
		const spinning = await submit(harness, "spin", "r-spin");
		await eventually(
			() => harness.durable.inspect(context),
			({ tasks }) => tasks.some(isRunningTool),
		);
		const other = await harness.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
		FAUX.setResponses([answer("pong")]);
		const pinged = await other.submit({ type: "input", content: "ping" }, context);
		assert.equal((await pinged.wait(context)).status, "done");
		const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
		await root.abort(context);
		assert.equal((await (await harness.durable.submission(spinning, context))!.wait(context)).status, "unanswered");
		// Opus S6, review round 1: the spinning script's thread itself ends, not only its call.
		assert.equal(threads.exits.length, 1);
		await threads.exits[0];
	});

	it("ends a computing script at its `timeout_ms`", async () => {
		const harness = await (await shelfWorld(() => [listTool])).harness(context);
		FAUX.setResponses([scripted('// @options: {"timeout_ms": 300}\nfor (;;) {}'), answer("ok")]);
		assert.equal(await ask(harness, "spin", "r-timeout"), "done");
		const result = await scriptResult(harness.durable);
		assert.equal(result.isError, true);
		assert.match(result.text, /timed out/);
	});

	it("fails a script past the heap cap with an out-of-memory error, and the worker goes on", async () => {
		const harness = await (await shelfWorld(() => [listTool])).harness(context);
		FAUX.setResponses([
			scripted("const kept = []; for (;;) kept.push({ index: kept.length, text: 'x'.repeat(64) });"),
			answer("ok"),
		]);
		assert.equal(await ask(harness, "grow", "r-heap"), "done");
		const result = await scriptResult(harness.durable);
		assert.equal(result.isError, true);
		assert.match(result.text, /out of memory/);
		FAUX.setResponses([scripted("return 'still here';"), answer("ok")]);
		assert.equal(await ask(harness, "again", "r-heap-after"), "done");
		assert.match((await scriptResult(harness.durable)).text, /still here/);
	});
});

/** p4's sandbox as a checkout runs it: pi-codemode's own worker file. */
const fromSource = () => workerSandbox({ worker: undefined });

/** Durable on `storage` with code mode from `make` and `extensions`, the root on the faux model. */
async function durableWith(
	storage: Storage,
	make: () => CodemodeSandboxBase,
	extensions: readonly Extension[],
): Promise<{ durable: Harness; close(): Promise<void> }> {
	const registry = createRegistry();
	registry.install(sessionCodemode(make));
	for (const extension of extensions) registry.install(extension);
	const models = createModels();
	models.setProvider(FAUX.provider);
	const durable = await Harness.open(storage, { models, registry }, context);
	await durable.root(context, { agent: { model: { provider: FAUX.provider.id, modelId: "m1" } } });
	durable.resume();
	return { durable, close: () => durable.close(context) };
}

/** Submits `text` to `durable`'s root and waits until it is settled; its status. */
async function askDurable(durable: Harness, text: string): Promise<string> {
	const root = (await durable.root(context))!;
	return (await (await root.submit({ type: "input", content: text }, context)).wait(context)).status;
}

describe("the sandbox's fingerprint", () => {
	it("ends a script a restart interrupted when the heap cap changed, running none of its calls again", async () => {
		const dir = await mkdtemp(join(tmpdir(), "p4-codemode-"));
		try {
			const file = join(dir, "durable.sqlite");
			const entered = gate();
			let runs = 0;
			const hold = defineExtension({
				name: "test.hold",
				tools: [
					defineTool({
						name: "hold",
						description: "Holds.",
						parameters: obj({}),
						structuredOutputSchema: str(),
						replay: "safe",
						direct: true,
						execute: async (_args, api, ctx) => {
							runs++;
							entered.resolve();
							if ((await api.readSignal(Go, "go", ctx))?.kind === "value") return said("go");
							return { kind: "sleep", signals: [Go.key("go")] };
						},
					}),
				],
			});
			const first = await durableWith(await openNodeSqliteStorage(file), fromSource, [hold]);
			FAUX.setResponses([scripted("return await tools.hold({});")]);
			const root = (await first.durable.root(context))!;
			const submitted = await root.submit({ type: "input", content: "hold" }, context);
			await entered.promise;
			await eventually(
				() => first.durable.inspect(context),
				({ tasks }) => tasks.some(isSleeping),
			);
			await first.close();
			const smaller = () => new CodemodeSandbox({ memoryLimitBytes: CODEMODE_HEAP_BYTES / 2 });
			FAUX.setResponses([answer("ok")]);
			const second = await durableWith(await openNodeSqliteStorage(file), smaller, [hold]);
			try {
				const resumed = (await second.durable.submission(submitted.id, context))!;
				assert.equal((await resumed.wait(context)).status, "done");
				const result = await scriptResult(second.durable);
				assert.equal(result.isError, true);
				assert.match(result.text, /the sandbox changed since it started/);
				assert.equal(runs, 1);
			} finally {
				await second.close();
			}
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});

describe("closing", () => {
	it("makes no sandbox before the first script, one for many, and releases it and Durable after close", async () => {
		let made = 0;
		let sandbox: WeakRef<object> | undefined;
		const counting = () => {
			made++;
			const created = fromSource();
			sandbox = new WeakRef(created);
			return created;
		};
		// In a function of its own, so nothing of this frame keeps the harness once it returns.
		const durable = await (async () => {
			const opened = await durableWith(new MemoryStorage(), counting, []);
			FAUX.setResponses([answer("plain")]);
			assert.equal(await askDurable(opened.durable, "hi"), "done");
			assert.equal(made, 0);
			FAUX.setResponses([scripted("return 1;"), scripted("return 2;"), answer("ok")]);
			assert.equal(await askDurable(opened.durable, "two"), "done");
			assert.equal(made, 1);
			await opened.close();
			return new WeakRef(opened.durable);
		})();
		assert.ok(await collected([sandbox!, durable]));
	});
});

describe("the notes tools through code mode", () => {
	// The notes plugin's real part, given the agent's real references (held as the session's worker), installed as the
	// harness installs a kind's part, in Durable with code mode; the end-to-end walk on a test server is ERNDL-1250's.
	const ROOT = fileURLToPath(new URL("../../notes/", import.meta.url));
	const AGENT = { kind: "agent", session: ids.session("s1") } as const;
	const SCRIPT = (titles: readonly string[]) =>
		[
			"const books = await tools.p4__notes__notes__list({});",
			'const groceries = books.find((book) => book.name === "Groceries");',
			"const page = await tools.p4__notes__notes__read({ notebook: groceries.notebook });",
			`for (const text of ${JSON.stringify(titles)}) {`,
			"  if (!page.rows.some((note) => note.text === text)) {",
			'    try { await tools.p4__notes__notes__write({ notebook: groceries.notebook, change: { kind: "add", text } }); }',
			'    catch (error) { return "refused " + text + ": " + error.message; }',
			"    await tools.pause({});",
			"  }",
			"}",
			'return "added";',
		].join("\n");

	it("adds Eggs and Coffee as the agent; Write taken back between them refuses Coffee and keeps Eggs", async () => {
		const n = await kindServer({ name: "p4.notes", root: ROOT, server: notesServer }, NotesKind, context);
		try {
			const s1 = await n.workspace(ids.session("s1"));
			const groceries = await n.thingIn(s1, "Groceries");
			const ann = await n.person("Ann", s1);
			const notes = async () => n.holding(ann, s1, groceries, async (ref, ctx) => (await ref.page!({}, ctx)).rows);
			for (const takeBack of [false, true]) {
				await n.giving({ session: ids.session("s1"), workspace: s1 }, [groceries], async (part: HarnessPart) => {
					let pauses = 0;
					const pause = defineExtension({
						name: "test.pause",
						tools: [
							defineTool({
								name: "pause",
								description: "Between two notes.",
								parameters: obj({}),
								structuredOutputSchema: str(),
								direct: true,
								execute: async () => {
									// After the first note of the second run, the agents are only Viewers of it: no Write.
									if (takeBack && pauses++ === 0) await n.role(s1, groceries, AGENT, "viewer");
									return said("ok");
								},
							}),
						],
					});
					// As the harness installs a kind's part: named after the kind, its tools behind code mode.
					const kind = defineExtension({
						name: NotesKind.name,
						namespace: { name: agentKind(NotesKind.name), description: part.description! },
						tools: (part.tools ?? []).map(installedTool),
					});
					const opened = await durableWith(new MemoryStorage(), fromSource, [kind, pause]);
					try {
						const titles = takeBack ? ["Milk", "Bread"] : ["Eggs", "Coffee"];
						FAUX.setResponses([scripted(SCRIPT(titles)), answer("ok")]);
						assert.equal(await askDurable(opened.durable, "groceries"), "done");
						const result = await scriptResult(opened.durable);
						if (takeBack) assert.match(result.text, /refused Bread: notes: you may not write/);
						else assert.match(result.text, /\badded\b/);
					} finally {
						await opened.close();
					}
				});
			}
			const rows = await notes();
			assert.deepEqual(rows.map(({ text }) => text).sort(), ["Coffee", "Eggs", "Milk"]);
			for (const { author } of rows) assert.deepEqual(author, { kind: "agent", session: "s1" });
		} finally {
			await n.close();
		}
	});
});

/**
 * The worker threads started from now on (`worker_threads` of `diagnostics_channel`), until `stop`: one exit per thread
 * started, each settling when its thread ends (so `exits.length` is the threads started).
 */
function watchThreads(): { readonly exits: Promise<void>[]; stop(): void } {
	const exits: Promise<void>[] = [];
	const onWorker = (message: unknown) => {
		// The channel's message: `{ worker }`, the thread started.
		const { worker } = message as { worker: Worker };
		exits.push(new Promise((resolve) => worker.once("exit", () => resolve())));
	};
	diagnostics.subscribe("worker_threads", onWorker);
	return { exits, stop: () => diagnostics.unsubscribe("worker_threads", onWorker) };
}

/** A tool task running (a script's `codemode` call). */
const isRunningTool = (task: {
	readonly record: { readonly kind: string };
	readonly state: { readonly kind: string };
}) => task.record.kind === "pi.tool" && task.state.kind === "running";

/** A tool task parked asleep (a nested call waiting on its signal). */
const isSleeping = (task: { readonly record: { readonly kind: string }; readonly state: { readonly kind: string } }) =>
	task.record.kind === "pi.tool" && task.state.kind === "sleeping";

/** The harness the world opened after `before` (a reload of the harness facet opens a new one). */
function waitForHarness(w: HarnessWorld, before: OpenHarness): Promise<OpenHarness> {
	return eventually(
		() => w.harness(context),
		(after) => after !== before,
	);
}
