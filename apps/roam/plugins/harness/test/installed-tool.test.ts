// How the harness installs a tool (`installed-tool.ts`, target §6, decision 149): a tool without `direct` is installed
// deferred and for scripts only, everything else as it was given; a direct tool as it is, less any `deferred` it was
// given (a plain literal, outside `defineTool`'s type), so it is offered, its `callers` kept; a `main` tool, a kind part's
// or an always-installed extension's, refuses a call in a subagent's conversation, model-issued or nested in a script
// there, and runs in a top-level one.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, obj, plugin, str } from "@earendil-works/pi-roam/v1";
import {
	type ConversationId,
	defineExtension,
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	ROOT_CONVERSATION_ID,
} from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "../contract.worker.ts";
import { defineTool } from "../harness-part.ts";
import { installedTool } from "../installed-tool.ts";
import {
	FAUX,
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

/** A kind tool behind code mode: a read that is safe to replay. */
const listTool = defineTool({
	name: "books__list",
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
		assert.equal(installed.description, listTool.description);
	});

	it("installs a direct tool without changing where it can be called", () => {
		const direct = defineTool({
			name: "read",
			description: "Reads.",
			parameters: obj({}),
			direct: true,
			execute: async () => ({ output: [] }),
		});
		const { execute: _execute, ...installed } = installedTool(direct);
		const { execute: _given, ...given } = direct;
		assert.deepEqual(installed, given);
	});

	it("offers a direct tool given `deferred`, which the harness owns, and keeps its `callers`", () => {
		// A plain literal, as an always-installed extension may give one: `defineTool`'s type refuses `deferred`.
		const execute = async () => ({ output: [] });
		const given = {
			name: "peek",
			description: "Peeks.",
			parameters: obj({}),
			direct: true,
			deferred: true,
			callers: ["model"],
			execute,
		} as const;
		const { execute: _execute, ...installed } = installedTool(given);
		assert.deepEqual(installed, {
			name: "peek",
			description: "Peeks.",
			parameters: given.parameters,
			direct: true,
			callers: ["model"],
		});
	});
});

/** The `main` case's kind: a subagent tool, and a main-only tool the model and scripts can call. */
const Desk = testNames.thing("desk", { version: 1, ticks: {}, input: obj({}) });

describe("a tool kept to the main conversation", () => {
	for (const given of ["a kind's part", "an always-installed extension"] as const) {
		it(`refuses a subagent's call, model-issued and from its script, and runs in the main conversation (${given})`, async () => {
			await mainOnly(given);
		});
	}
});

/** The main-only case, its main-only tool given by `given` (Opus M1, review round 1: a plugin's ran in a subagent). */
async function mainOnly(given: "a kind's part" | "an always-installed extension"): Promise<void> {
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
		facets:
			given === "a kind's part"
				? [partFacet("test.desk", Desk, () => ({ tools: [secret, spawn] }))]
				: [
						partFacet("test.desk", Desk, () => ({ tools: [spawn] })),
						{
							name: "test.plugin",
							facet: defineFacet((_host, self) =>
								self.contribute(HarnessPlugins, [defineExtension({ name: "test.plugin", tools: [secret] })]),
							),
						},
					],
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
	const id = await harness.submit(undefined, { text: "go", requestId: "r-main", author: SENDER }, context);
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
}
