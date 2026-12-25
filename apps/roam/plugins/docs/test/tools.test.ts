// The docs tools kind (`pi.docs.tools`), a tool switches kind (`toolSwitches`), in a real session (`testHarness`):
// Pi's, seeded with both switches on, gives `pi__docs__tools__list` and `pi__docs__tools__read`; a session's own, made with `read` off,
// overrides it, so the next request lacks `pi__docs__tools__read` and a call of it is refused; a switch a person flips (the kind's
// `switchTool`) gives the tool back or takes another away at the next request; the agents read the switches with
// `config` and, a session's own being Editor of it, may not `switch` them; with `manage` off the kind's own tools are
// gone too, and come back with it; Pi's coming back once the session's own is gone.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type ThingId, withTicks } from "@earendil-works/pi-roam/v1";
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
import { harnessBuiltIns } from "../../../test/support.ts";
import { eventually } from "../../../test/until.ts";
import { type DocsToolsId, DocsToolsKind } from "../contract.ts";

/** The docs plugin's folder: its worker facet is the session's. */
const DOCS = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
let own: ThingId;

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER], leaveOut: harnessBuiltIns("docs") }, context);
	h = await testHarness(t, { plugins: [DOCS] }, context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** The docs tools the agent is offered now, sorted. */
async function offered(): Promise<string[]> {
	const harness = await h.harness(context);
	const agent = await (await harness.durable.root(context)).agent(context);
	return agent.callable
		.map(({ name }) => name)
		.filter((name) => name === "pi__docs__tools__list" || name === "pi__docs__tools__read")
		.sort();
}

/** The docs tools kind's own tools the agent is offered now, sorted. */
async function managing(): Promise<string[]> {
	const harness = await h.harness(context);
	const agent = await (await harness.durable.root(context)).agent(context);
	const own = ["pi__docs__tools__make", "pi__docs__tools__config", "pi__docs__tools__switch"];
	return agent.callable
		.map(({ name }) => name)
		.filter((name) => own.includes(name))
		.sort();
}

/** The code-mode section of the main conversation's system prompt at its last request. */
async function codemodeSection(): Promise<string> {
	const harness = await h.harness(context);
	const { messages } = await (await harness.durable.root(context)).context(context);
	const system = messages.findLast((message) => message.role === "system");
	assert.ok(system?.role === "system");
	const section = system.sections?.codemode;
	assert.ok(typeof section === "string", "no codemode section");
	return section;
}

/** Flips switch `tool` of the session's own docs tools as the machine's owner. */
async function flip(tool: "list" | "read" | "manage", on: boolean): Promise<void> {
	const owner = await t.client(await machineOwner(t, context), context);
	await owner.root(async (ctx) => {
		const switches = withTicks(
			await ctx.get(DocsToolsKind.contract, { workspace: h.workspace, thing: own as DocsToolsId }),
			"edit",
		);
		assert.ok(switches !== undefined, "the owner switches them");
		await switches.switchTool({ tool, on }, ctx);
	}, context);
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

describe("the docs tools", () => {
	it("are both given by Pi's seeded docs tools", async () => {
		assert.deepEqual(await eventually(offered, (tools) => tools.length === 2), [
			"pi__docs__tools__list",
			"pi__docs__tools__read",
		]);
	});

	it("lack read once the session's own docs tools switch it off, and refuse a call of it", async () => {
		const { person } = await machineOwner(t, context);
		own = await t.host.root(
			async (ctx) =>
				(
					await makeThing(
						await ctx.get(Things, {}),
						DocsToolsKind,
						{
							workspace: h.workspace,
							name: "Documentation tools",
							input: { disabled: ["read"] },
							by: { kind: "person", person },
						},
						ctx,
					)
				).thing,
			context,
		);
		await h.held(own, (held) => held.granted.has("use"), within("the session's docs tools", context));
		assert.deepEqual(await eventually(offered, (tools) => !tools.includes("pi__docs__tools__read")), [
			"pi__docs__tools__list",
		]);
		const refused = await script('return await tools.pi__docs__tools__read({ doc: "pi:pi-roam" });');
		assert.equal(refused.isError, true, refused.text);
	});

	it("give a tool back and take another away as a person flips their switches", async () => {
		await flip("read", true);
		await flip("list", false);
		assert.deepEqual(
			await eventually(offered, (tools) => tools.length === 1 && tools[0] === "pi__docs__tools__read"),
			["pi__docs__tools__read"],
		);
	});

	it("let the session's own agents read the switches but not switch them", async () => {
		const read = await script(`return await tools.pi__docs__tools__config({ thing: "${own}" });`);
		assert.equal(read.isError, false, read.text);
		assert.match(read.text, /"disabled":\["list"\]/);
		const switched = await script(
			`return await tools.pi__docs__tools__switch({ thing: "${own}", tool: "list", on: true });`,
		);
		assert.equal(switched.isError, true);
		assert.ok(
			switched.text.includes(
				`you may read ${own} but not edit it (pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`,
			),
			switched.text,
		);
	});

	it("lack the kind's own tools while `manage` is off, and refuse a call of them", async () => {
		const all = ["pi__docs__tools__config", "pi__docs__tools__make", "pi__docs__tools__switch"];
		assert.deepEqual(await managing(), all);
		await flip("manage", false);
		assert.deepEqual(await eventually(managing, (tools) => tools.length === 0), []);
		const refused = await script(`return await tools.pi__docs__tools__config({ thing: "${own}" });`);
		assert.equal(refused.isError, true, refused.text);
		await flip("manage", true);
		assert.deepEqual(await eventually(managing, (tools) => tools.length === 3), all);
	});

	it("leave the namespace's line out of the next request once every switch is off", async () => {
		await flip("read", false);
		await flip("manage", false);
		await eventually(offered, (tools) => tools.length === 0);
		await eventually(managing, (tools) => tools.length === 0);
		h.respond([fauxAssistantMessage([fauxText("ok")])]);
		assert.equal((await h.ask("hi", context)).status, "done");
		assert.doesNotMatch(await codemodeSection(), /pi__docs__tools/);
		await flip("read", true);
		await flip("manage", true);
		await eventually(offered, (tools) => tools.length === 1);
		await eventually(managing, (tools) => tools.length === 3);
		h.respond([fauxAssistantMessage([fauxText("ok")])]);
		assert.equal((await h.ask("hi", context)).status, "done");
		assert.match(await codemodeSection(), /\n- pi__docs__tools: /);
	});

	it("come from Pi's again once the session's own is gone", async () => {
		await t.host.root(async (ctx) => (await ctx.get(Things, {})).remove({ thing: own }, ctx), context);
		assert.deepEqual(await eventually(offered, (tools) => tools.length === 2), [
			"pi__docs__tools__list",
			"pi__docs__tools__read",
		]);
	});
});
