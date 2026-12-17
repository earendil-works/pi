// The context tools' switches and values in a real session (`testHarness`): Pi's seeded context tools give `search`,
// `read` and `handoff`; a session's own with `search` and `handoff` off leaves only `read`, a call of `search` refused;
// on again, they come back; its `searchLimit` is the hits a search answers when it asks for no number.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type ThingId } from "@earendil-works/p4/v1";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import {
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/p4/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/p4/v1/worker";
import { eventually } from "../../../test/until.ts";
import { type ContextToolsId, ContextToolsKind } from "../contract.ts";
import { ContextToolsStore } from "../store.ts";

/** The context plugin, and the search plugin whose worker feeds the index. */
const PLUGINS = [
	fileURLToPath(new URL("../", import.meta.url)),
	fileURLToPath(new URL("../../search/", import.meta.url)),
];

let t: TestServer;
let h: TestHarness;
let own: ThingId;

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: PLUGINS }, context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** The context tools the agent is offered now (behind code mode and direct), sorted. */
async function offered(): Promise<string[]> {
	const harness = await h.harness(context);
	const agent = await (await harness.durable.root(context)).agent(context);
	// Scripts call search and read; the model calls handoff directly.
	return [...agent.callable, ...agent.tools]
		.map(({ name }) => name)
		.filter((name) => ["pi__context__tools__search", "pi__context__tools__read", "handoff"].includes(name))
		.sort();
}

/** Runs `code` as a script of the agents' next turn: its text as the model got it, and whether it failed. */
async function script(code: string): Promise<{ readonly text: string; readonly isError: boolean }> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await h.ask("go", context)).status, "done");
	const { text, isError } = h
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!;
	return { text, isError };
}

/** Every context tool. */
const ALL = ["handoff", "pi__context__tools__read", "pi__context__tools__search"];

describe("the context tools' switches", () => {
	it("give search, read and handoff through Pi's seeded context tools", async () => {
		assert.deepEqual(await eventually(offered, (tools) => tools.length === 3), ALL);
	});

	it("leave only read once the session's own switch search and handoff off, and refuse a search", async () => {
		const { person } = await machineOwner(t, context);
		own = await t.host.root(
			async (ctx) =>
				(
					await makeThing(
						await ctx.get(Things, {}),
						ContextToolsKind,
						{
							workspace: h.workspace,
							name: "Context tools",
							input: { disabled: ["search", "handoff"] },
							by: { kind: "person", person },
						},
						ctx,
					)
				).thing,
			context,
		);
		await h.held(own, (held) => held.granted.has("use"), within("the session's context tools", context));
		assert.deepEqual(await eventually(offered, (tools) => tools.length === 1), ["pi__context__tools__read"]);
		const refused = await script('return await tools.pi__context__tools__search({ query: "go" });');
		assert.equal(refused.isError, true, refused.text);
	});

	it("give them back once switched on again", async () => {
		const store = await t.host.get(ContextToolsStore, {}, context);
		await store.switchTool({ contextTools: own as ContextToolsId, tool: "search", on: true }, context);
		await store.switchTool({ contextTools: own as ContextToolsId, tool: "handoff", on: true }, context);
		assert.deepEqual(await eventually(offered, (tools) => tools.length === 3), ALL);
	});

	it("answer a search asking for no number with the search limit's hits", async () => {
		const store = await t.host.get(ContextToolsStore, {}, context);
		await store.configure({ contextTools: own as ContextToolsId, change: { searchLimit: 1 } }, context);
		// Three earlier messages say "apple"; the search's one hit is the limit's.
		for (const n of [1, 2, 3]) {
			h.respond([fauxAssistantMessage([fauxText(`apple ${n}`)])]);
			assert.equal((await h.ask(`apple ${n}`, context)).status, "done");
		}
		const found = await eventually(
			() => script('return await tools.pi__context__tools__search({ query: "apple" });'),
			({ text }) => text.includes('"hits"') && text.includes('"more":true'),
		);
		const hits = JSON.parse(found.text.slice(found.text.indexOf("{"))).hits as unknown[];
		assert.equal(hits.length, 1, found.text);
	});
});
