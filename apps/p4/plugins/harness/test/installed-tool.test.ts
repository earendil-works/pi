// How the harness installs a kind part's tool (`installed-tool.ts`, target §6, decision 149): a tool without `direct`
// is installed deferred and for scripts only, everything else as the part gave it; a direct tool as it is; a `main`
// tool refuses a call in a subagent's conversation, model-issued or nested in a script there, and runs in a top-level
// one.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineThing, obj, str } from "@earendil-works/p4/v1";
import {
	type ConversationId,
	defineTool,
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	ROOT_CONVERSATION_ID,
} from "@earendil-works/p4/v1/worker";
import { installedTool } from "../installed-tool.ts";
import {
	FAUX,
	type HarnessWorld,
	harnessWorld,
	holdingOf,
	ModelProviderKind,
	PROVIDER,
	partFacet,
	SETTINGS,
} from "./world.ts";

let world: HarnessWorld | undefined;

afterEach(async () => {
	await world?.close(context);
	world = undefined;
});

/** A kind tool behind code mode: a read that is safe to replay. */
const listTool = defineTool({
	name: "books_list",
	description: "Lists the books.",
	parameters: obj({ shelf: str() }),
	structuredOutputSchema: obj({ shelf: str() }),
	replay: "safe",
	execute: async ({ shelf }) => ({ output: [{ type: "text", text: shelf }], structuredOutput: { shelf } }),
});

describe("installing a part's tool", () => {
	it("installs a tool without `direct` deferred and for scripts only, keeping the rest", () => {
		const installed = installedTool(listTool);
		assert.equal(installed.deferred, true);
		assert.deepEqual(installed.callers, ["tools"]);
		assert.equal(installed.replay, "safe");
		assert.equal(installed.structuredOutputSchema, listTool.structuredOutputSchema);
		assert.equal(installed.parameters, listTool.parameters);
		assert.equal(installed.execute, listTool.execute);
	});

	it("installs a direct tool as it is", () => {
		const direct = defineTool({
			name: "read",
			description: "Reads.",
			parameters: obj({}),
			direct: true,
			execute: async () => ({ output: [] }),
		});
		assert.equal(installedTool(direct), direct);
	});
});

/** The `main` case's kind: a subagent tool, and a main-only tool the model and scripts can call. */
const Desk = defineThing("test.desk", { version: 1, ticks: {}, input: obj({}) });

describe("a tool kept to the main conversation", () => {
	it("refuses a subagent's call, model-issued and from its script, and runs in the main conversation", async () => {
		let runs = 0;
		let child: ConversationId | undefined;
		const secret = defineTool({
			name: "desk_secret",
			description: "Reads the secret.",
			parameters: obj({}),
			structuredOutputSchema: str(),
			direct: true,
			scope: "main",
			execute: async () => {
				runs++;
				return { output: [{ type: "text", text: "s3cret" }], structuredOutput: "s3cret" };
			},
		});
		const spawn = defineTool({
			name: "desk_spawn",
			description: "Asks a subagent.",
			parameters: obj({ task: str() }),
			direct: true,
			execute: async ({ task }, api, ctx) => {
				const id = await api.commit(
					async (tx) => (await tx.createConversation({ ownership: { kind: "task", taskId: api.taskId } })).id,
					ctx,
				);
				child = id;
				const handle = (await api.conversation(id, ctx))!;
				const submitted = await handle.submit({ type: "input", content: task, requestId: "child" }, ctx);
				return { output: [{ type: "text", text: (await submitted.wait(ctx)).status }] };
			},
		});
		world = await harnessWorld(context, {
			holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Desk.name]: [] }),
			settings: SETTINGS,
			facets: [partFacet("test.desk", Desk, () => ({ tools: [secret, spawn] }))],
		});
		const harness = await world.harness(context);
		const script = { code: "return await tools.desk_secret({});" };
		FAUX.setResponses([
			fauxAssistantMessage([fauxToolCall("desk_spawn", { task: "look" })], { stopReason: "toolUse" }),
			// The subagent: the tool itself, then from a script.
			fauxAssistantMessage([fauxToolCall("desk_secret", {})], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxToolCall("codemode", script)], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("could not")]),
			// The main conversation, both ways.
			fauxAssistantMessage([fauxToolCall("desk_secret", {}), fauxToolCall("codemode", script)], {
				stopReason: "toolUse",
			}),
			fauxAssistantMessage([fauxText("ok")]),
		]);
		const id = await harness.submit(undefined, { text: "go", requestId: "r-main" }, context);
		assert.equal((await (await harness.durable.submission(id, context))!.wait(context)).status, "done");
		const results = async (conversation: ConversationId) =>
			(await (await harness.durable.conversation(conversation, context))!.context(context)).messages.flatMap(
				(message) =>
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
		const sub = await results(child!);
		assert.deepEqual(
			sub.map(({ tool, isError }) => [tool, isError]),
			[
				["desk_secret", true],
				["codemode", true],
			],
		);
		for (const { text } of sub) assert.match(text, /desk_secret is for the session's top-level conversations/);
		const main = (await results(ROOT_CONVERSATION_ID)).filter(({ tool }) => tool !== "desk_spawn");
		assert.deepEqual(
			main.map(({ tool, isError }) => [tool, isError]),
			[
				["desk_secret", false],
				["codemode", false],
			],
		);
		assert.match(main[1]!.text, /s3cret/);
		// Refused before it ran: only the main conversation's two calls ran the tool.
		assert.equal(runs, 2);
	});
});
