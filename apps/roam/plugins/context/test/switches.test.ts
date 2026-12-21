// The context tools' switches and values in a real session (`testHarness`): Pi's seeded context tools give `search`,
// `read` and `handoff`; a session's own, its value starting from its make's input, with `search` and `handoff` off
// leaves only `read`, a call of `search` refused; flipped on again at once, both come back; its `searchLimit` is the
// hits a search answers when it asks for no number; with `manage` off the kind's own tools are gone and a call of one
// refused, and come back with it.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type ThingId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { eventually } from "../../../test/until.ts";
import { type ContextSwitch, type ContextToolsId, ContextToolsKind } from "../contract.ts";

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

/** The context tools kind's own tools the agent is offered now, sorted. */
async function managing(): Promise<string[]> {
	const harness = await h.harness(context);
	const agent = await (await harness.durable.root(context)).agent(context);
	return agent.callable
		.map(({ name }) => name)
		.filter((name) => OWN.includes(name))
		.sort();
}

/** Flips switch `tool` of the session's own context tools as the machine's owner; answers the switches off then. */
async function flip(tool: ContextSwitch, on: boolean): Promise<string[]> {
	const owner = await t.client(await machineOwner(t, context), context);
	return owner.root(async (ctx) => (await edited(ctx)).switchTool({ tool, on }, ctx), context);
}

/** The session's own context tools' switches off and values, as the machine's owner reads them now. */
async function stored(): Promise<{ readonly disabled: readonly string[]; readonly searchLimit: number }> {
	const owner = await t.client(await machineOwner(t, context), context);
	return owner.root(async (ctx) => {
		const read = await edited(ctx);
		return { disabled: read.disabled.value, searchLimit: read.searchLimit.value };
	}, context);
}

/** The session's own context tools held with Edit in `ctx`. */
async function edited(ctx: Ctx<PiRoamPrincipal>) {
	const edit = withTicks(
		await ctx.get(ContextToolsKind.contract, { workspace: h.workspace, thing: own as ContextToolsId }),
		"edit",
	);
	assert.ok(edit !== undefined, "the owner edits them");
	return edit;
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

/** The kind's own tools, sorted. */
const OWN = [
	"pi__context__tools__config",
	"pi__context__tools__configure",
	"pi__context__tools__make",
	"pi__context__tools__switch",
];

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
							input: { disabled: ["handoff", "search"], searchLimit: 7 },
							by: { kind: "person", person },
						},
						ctx,
					)
				).thing,
			context,
		);
		await h.held(own, (held) => held.granted.has("use"), within("the session's context tools", context));
		// The value starts from the make's input, the switches in the kind's order.
		assert.deepEqual(await stored(), { disabled: ["search", "handoff"], searchLimit: 7 });
		assert.deepEqual(await eventually(offered, (tools) => tools.length === 1), ["pi__context__tools__read"]);
		const refused = await script('return await tools.pi__context__tools__search({ query: "go" });');
		assert.equal(refused.isError, true, refused.text);
	});

	it("give them back once both are switched on again at once, each flip holding", async () => {
		await Promise.all([flip("search", true), flip("handoff", true)]);
		assert.deepEqual(await stored(), { disabled: [], searchLimit: 7 });
		assert.deepEqual(await eventually(offered, (tools) => tools.length === 3), ALL);
	});

	it("answer a search asking for no number with the search limit's hits", async () => {
		const owner = await t.client(await machineOwner(t, context), context);
		assert.deepEqual(
			await owner.root(async (ctx) => (await edited(ctx)).configure({ searchLimit: 1 }, ctx), context),
			{ searchLimit: 1 },
		);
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

	it("lack the kind's own tools while `manage` is off, and refuse a call of them", async () => {
		assert.deepEqual(await eventually(managing, (tools) => tools.length === OWN.length), OWN);
		assert.deepEqual(await flip("manage", false), ["manage"]);
		assert.deepEqual(await eventually(managing, (tools) => tools.length === 0), []);
		const refused = await script(`return await tools.pi__context__tools__config({ thing: "${own}" });`);
		assert.equal(refused.isError, true, refused.text);
		// The context tools themselves stay.
		assert.deepEqual(await offered(), ALL);
		await flip("manage", true);
		assert.deepEqual(await eventually(managing, (tools) => tools.length === OWN.length), OWN);
		const read = await script(`return await tools.pi__context__tools__config({ thing: "${own}" });`);
		assert.equal(read.isError, false, read.text);
	});
});
