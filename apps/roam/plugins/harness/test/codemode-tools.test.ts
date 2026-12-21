// The code mode kind's value and its `manage` switch (`codemode-tools.ts`, the kind's server in `server.ts`) in a real
// session (`testHarness`): Pi's seeded code mode gives the agents the kind's own tools (`make`, `config`, `switch`,
// `configure`); a session's own, made with a budget and `manage` off, starts its value from that input, and the next
// request lacks the kind's own tools while a call of one is refused; a person switching `manage` on gives them back, a
// `configure` keeps the switches, and off again takes them away.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type CodemodeId, CodemodeKind } from "@earendil-works/pi-roam/v1/harness";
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

let t: TestServer;
let h: TestHarness;
let own: CodemodeId;

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER], leaveOut: harnessBuiltIns() }, context);
	h = await testHarness(t, { plugins: [] }, context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** The code mode kind's own tools. */
const OWN_TOOLS = [
	"pi__harness__codemode__config",
	"pi__harness__codemode__configure",
	"pi__harness__codemode__make",
	"pi__harness__codemode__switch",
];

/** The code mode kind's own tools the agent is offered now, sorted. */
async function managing(): Promise<string[]> {
	const harness = await h.harness(context);
	const agent = await (await harness.durable.root(context)).agent(context);
	return agent.callable
		.map(({ name }) => name)
		.filter((name) => OWN_TOOLS.includes(name))
		.sort();
}

/** The session's own code mode as the machine's owner edits it, with Edit. */
async function edited<T>(
	fn: (edit: NonNullable<ReturnType<typeof withEdit>>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	const owner = await t.client(await machineOwner(t, context), context);
	return owner.root(async (ctx) => {
		const edit = withEdit(await ctx.get(CodemodeKind.contract, { workspace: h.workspace, thing: own }));
		assert.ok(edit !== undefined, "the owner edits it");
		return fn(edit, ctx);
	}, context);
}

/** `ref` with Edit granted. */
const withEdit = (ref: Reference<typeof CodemodeKind.contract>) => withTicks(ref, "edit");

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

describe("the code mode kind's own tools", () => {
	it("are given by Pi's seeded code mode", async () => {
		assert.deepEqual(await eventually(managing, (tools) => tools.length === 4), OWN_TOOLS);
	});

	it("start a made one's value from its input, and are withheld with its `manage` off, a call refused", async () => {
		const { person } = await machineOwner(t, context);
		own = await t.host.root(
			async (ctx) =>
				(
					await makeThing(
						await ctx.get(Things, {}),
						CodemodeKind,
						{
							workspace: h.workspace,
							name: "Code mode",
							input: { maxOutputTokens: 5_000, disabled: ["manage"] },
							by: { kind: "person", person },
						},
						ctx,
					)
				).thing,
			context,
		);
		await h.held(own, (held) => held.granted.has("use"), within("the session's code mode", context));
		assert.deepEqual(
			await edited(async (edit) => ({
				enabled: edit.enabled.value,
				maxOutputTokens: edit.maxOutputTokens.value,
				disabled: edit.disabled.value,
			})),
			{ enabled: true, maxOutputTokens: 5_000, disabled: ["manage"] },
		);
		assert.deepEqual(await eventually(managing, (tools) => tools.length === 0), []);
		const refused = await script(`return await tools.pi__harness__codemode__config({ thing: "${own}" });`);
		assert.equal(refused.isError, true, refused.text);
	});

	it("come back as a person switches `manage` on, keep it across a configure, and go with it off again", async () => {
		assert.deepEqual(await edited((edit, ctx) => edit.switchTool({ tool: "manage", on: true }, ctx)), []);
		assert.deepEqual(await eventually(managing, (tools) => tools.length === 4), OWN_TOOLS);
		assert.deepEqual(await edited((edit, ctx) => edit.configure({ maxOutputTokens: 20_000 }, ctx)), {
			maxOutputTokens: 20_000,
		});
		const read = await script(`return await tools.pi__harness__codemode__config({ thing: "${own}" });`);
		assert.equal(read.isError, false, read.text);
		assert.match(read.text, /"enabled":true,"maxOutputTokens":20000,"disabled":\[\]/);
		assert.deepEqual(await edited((edit, ctx) => edit.switchTool({ tool: "manage", on: false }, ctx)), ["manage"]);
		assert.deepEqual(await eventually(managing, (tools) => tools.length === 0), []);
		await edited((edit, ctx) => edit.switchTool({ tool: "manage", on: true }, ctx));
		assert.deepEqual(await eventually(managing, (tools) => tools.length === 4), OWN_TOOLS);
	});
});
