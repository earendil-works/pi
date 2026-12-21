// The subagent tools kind's tools for the agents (`agent-tools.ts`) and the harness part that offers the subagent tools
// (`worker.ts`), run by a real session's agents on a faux model (`testHarness`, with the subagents plugin's worker
// facet). Each case starts from the same place (`fresh`): the session right below Pi, showing things, without subagent
// tools of its own, Pi's switched on with `manage` on, its agents at the role the case names there. A session's own
// agents (Editor of their session) read the subagent tools in effect (Pi's seeded ones, `config`) but may neither
// switch them nor make their own (both need Admin for agents), each refused with its fix. Pi's switched off takes the
// subagent tools away and on gives them back; Pi's `manage` off takes the kind's own tools away and refuses a call of
// one, on gives them back. Agents Admin of their session make their own there switched off: `in-effect`, the tools gone
// at once; `switch` turns it back on, and switches `manage` alone; a make at a place off the session's path is
// `elsewhere`, and starts from what is in effect there (left out: kept; given: its own).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type Party,
	type Role,
	sessionOf,
	type ThingId,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	Place,
	TEST_MODEL_PROVIDER,
	TEST_PLACES,
	type TestHarness,
	type TestServer,
	type TestThings,
	testHarness,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { eventually } from "../../../test/until.ts";
import { SubagentToolsKind } from "../contract.ts";
import { SUBAGENT_ACTIONS, subagentTool } from "../names.ts";

/** The subagents plugin's folder: its worker facet is the session's. */
const SUBAGENTS = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
let store: TestThings;
let pi: WorkspaceId;
let by: { readonly kind: "person"; readonly person: Awaited<ReturnType<typeof machineOwner>>["person"] };

before(async () => {
	t = await testServer({ plugins: [TEST_PLACES, TEST_MODEL_PROVIDER] }, context);
	by = { kind: "person", person: (await machineOwner(t, context)).person };
	h = await testHarness(t, { plugins: [SUBAGENTS] }, context);
	store = await thingsStore(t.host, context);
	pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** The session's agents as a party. */
const agents = (): Party => ({ kind: "agent", session: sessionOf(h.workspace) });

/** Runs `code` as a script of the agents' next turn: its value parsed, or its error's line. */
async function script(code: string): Promise<unknown> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await h.ask("go", context)).status, "done");
	const { isError, text } = h
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!;
	if (isError) return { error: text.slice(text.indexOf("Error:"), text.indexOf("\n", text.indexOf("Error:"))) };
	return JSON.parse(text.slice(text.indexOf("{")));
}

/** The subagent tools kind's own tools the agent is offered now, sorted. */
async function managing(): Promise<string[]> {
	const harness = await h.harness(context);
	const agent = await (await harness.durable.root(context)).agent(context);
	const own = ["pi__subagents__tools__config", "pi__subagents__tools__make", "pi__subagents__tools__switch"];
	return agent.callable
		.map(({ name }) => name)
		.filter((name) => own.includes(name))
		.sort();
}

/** The subagent tools (spawn, send, ...), each behind code mode in the kind's namespace. */
const SUBAGENT_TOOLS = SUBAGENT_ACTIONS.map(subagentTool);

/** Whether the agent is offered the subagent tools now: all of them (`true`), none (`false`), else some (`"some"`). */
async function offered(): Promise<boolean | "some"> {
	const harness = await h.harness(context);
	const agent = await (await harness.durable.root(context)).agent(context);
	const callable = new Set(agent.callable.map(({ name }) => name));
	const given = SUBAGENT_TOOLS.filter((name) => callable.has(name)).length;
	return given === SUBAGENT_TOOLS.length ? true : given === 0 ? false : "some";
}

describe("the subagent tools' tools", () => {
	it("let a session's own agents read the subagent tools in effect, never switch or make them", async () => {
		await fresh("editor");
		const thing = await seeded();
		assert.deepEqual(await script(`return await tools.pi__subagents__tools__config({ thing: "${thing}" });`), {
			enabled: true,
			disabled: [],
		});
		assert.deepEqual(
			[
				await script(`return await tools.pi__subagents__tools__switch({ thing: "${thing}", on: false });`),
				await script("return await tools.pi__subagents__tools__make({ enabled: false });"),
			],
			[
				{
					error: `Error: you may read ${thing} but not edit it (pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`,
				},
				{
					error:
						`Error: you may not make pi__subagents__tools in ${h.workspace}: making it needs Admin there ` +
						`(agents; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it); if one lives there already, change that one (find it with ` +
						`pi__things__workspace__things; api("pi__subagents__tools") lists its tools)`,
				},
			],
		);
	});

	it("take the subagent tools away while Pi's is switched off, and give them back once on", async () => {
		await fresh("editor");
		await eventually(offered, (on) => on === true);
		await switchPi(false);
		await eventually(offered, (on) => on === false);
		await switchPi(true);
		await eventually(offered, (on) => on === true);
	});

	it("lack the kind's own tools while Pi's `manage` is off, and refuse a call of them; on gives them back", async () => {
		await fresh("editor");
		const thing = await seeded();
		const all = ["pi__subagents__tools__config", "pi__subagents__tools__make", "pi__subagents__tools__switch"];
		assert.deepEqual(await eventually(managing, (tools) => tools.length === 3), all);
		await managePi(false);
		assert.deepEqual(await eventually(managing, (tools) => tools.length === 0), []);
		assert.equal(await offered(), true, "the subagent tools stay");
		const refused = await script(`return await tools.pi__subagents__tools__config({ thing: "${thing}" });`);
		assert.match(JSON.stringify(refused), /^\{"error":"Error: /);
		await managePi(true);
		assert.deepEqual(await eventually(managing, (tools) => tools.length === 3), all);
	});

	it("make their own as Admins switched off: in effect at once, switched back on; elsewhere off the path", async () => {
		await fresh("admin");
		const made = (await script("return await tools.pi__subagents__tools__make({ enabled: false });")) as {
			thing: string;
			applies: string;
		};
		assert.equal(made.applies, "in-effect");
		assert.equal(await offered(), false, "the subagent tools gone at once");
		assert.deepEqual(
			await script(`return await tools.pi__subagents__tools__switch({ thing: "${made.thing}", on: true });`),
			{ enabled: true, disabled: [] },
		);
		await eventually(offered, (on) => on === true);
		// `manage` off and back on through the agents' own switch: the subagent switch left alone. Off, the kind's own
		// tools leave with it, so a person switches it back here.
		assert.deepEqual(
			await script(
				`return await tools.pi__subagents__tools__switch({ thing: "${made.thing}", tool: "manage", on: false });`,
			),
			{ enabled: true, disabled: ["manage"] },
		);
		await eventually(managing, (tools) => tools.length === 0);
		await manage(made.thing as ThingId, h.workspace, true);
		await eventually(managing, (tools) => tools.length === 3);
		// Off the session's path: no wait.
		const off = await placeBelow(pi, "Off");
		await store.setRole({ workspace: off, party: agents(), role: "admin", source: by, by }, context);
		const elsewhere = (await script(`return await tools.pi__subagents__tools__make({ workspace: "${off}" });`)) as {
			applies: string;
		};
		assert.equal(elsewhere.applies, "elsewhere");
	});

	it("start a make from those in effect where it is made: left out kept, given its own", async () => {
		await fresh("editor");
		// P's own subagent tools switched off; the agents Admin of two places below it.
		const p = await placeBelow(pi, "P");
		await t.host.root(
			async (ctx) =>
				makeThing(
					await ctx.get(Things, {}),
					SubagentToolsKind,
					{ workspace: p, name: "P's", input: { enabled: false }, by },
					ctx,
				),
			context,
		);
		const [kept, given] = [await placeBelow(p, "Kept"), await placeBelow(p, "Given")];
		for (const at of [kept, given])
			await store.setRole({ workspace: at, party: agents(), role: "admin", source: by, by }, context);
		const read = await script(`
			const a = await tools.pi__subagents__tools__make({ workspace: "${kept}" });
			const b = await tools.pi__subagents__tools__make({ workspace: "${given}", enabled: true });
			return {
				kept: await tools.pi__subagents__tools__config({ thing: a.thing }),
				given: await tools.pi__subagents__tools__config({ thing: b.thing }),
			};
		`);
		assert.deepEqual(read, { kept: { enabled: false, disabled: [] }, given: { enabled: true, disabled: [] } });
	});
});

/**
 * Puts the session back right below Pi, showing things, its agents at `role` there, without subagent tools of its own,
 * Pi's switched on with `manage` on.
 */
async function fresh(role: Role) {
	const { parent } = (await store.workspace(h.workspace, context))!;
	if (parent !== pi) await store.moveWorkspace({ parent, workspace: h.workspace, to: pi }, context);
	await store.setDefaults({ workspace: h.workspace, showsThings: true }, context);
	await store.setRole({ workspace: h.workspace, party: agents(), role, source: by, by }, context);
	for (const thing of await ownSubagentTools()) await store.remove({ workspace: h.workspace, thing }, context);
	await switchPi(true);
	await managePi(true);
}

/** Pi's seeded subagent tools, once made. */
async function seeded(): Promise<ThingId> {
	const one = await t.host.get(OneThing, { kind: SubagentToolsKind.name }, context);
	try {
		return await until(one.thing, (id) => id !== "", within("the seeded subagent tools", context));
	} finally {
		one.release();
	}
}

/** Switches Pi's subagent tools on or off, as the machine's owner. */
async function switchPi(enabled: boolean): Promise<void> {
	const thing = await seeded();
	const { person, name } = await machineOwner(t, context);
	await t.host.root(
		async (ctx) =>
			withTicks(await ctx.get(SubagentToolsKind.contract, { workspace: pi, thing }), "edit")!.set({ enabled }, ctx),
		context,
		{ principal: { kind: "person", person, name } },
	);
}

/** Switches `manage` of Pi's subagent tools on or off, as the machine's owner. */
async function managePi(on: boolean): Promise<void> {
	await manage(await seeded(), pi, on);
}

/** Switches `manage` of subagent tools `thing` living in `workspace` on or off, as the machine's owner. */
async function manage(thing: ThingId, workspace: WorkspaceId, on: boolean): Promise<void> {
	const { person, name } = await machineOwner(t, context);
	await t.host.root(
		async (ctx) =>
			withTicks(await ctx.get(SubagentToolsKind.contract, { workspace, thing }), "edit")!.switchTool(
				{ tool: "manage", on },
				ctx,
			),
		context,
		{ principal: { kind: "person", person, name } },
	);
}

/** The subagent tools living in the session, read as the server. */
const ownSubagentTools = () =>
	t.host.root(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: h.workspace, kind: SubagentToolsKind.name, from: "" });
		// The list is sent only while followed: one look, then let go.
		const listed = await things.list.watch(ctx);
		const rows = listed.value.rows.filter((row) => row.from === null).map((row) => row.thing);
		await listed.stop();
		return rows;
	}, context);

/** A workspace right below `parent`, made by the machine's owner. */
const placeBelow = (parent: WorkspaceId, name: string) =>
	t.host.root(
		async (ctx) =>
			(await makeWorkspace(await ctx.get(Things, {}), Place, { workspace: parent, name, input: {}, by }, ctx))
				.workspace,
		context,
	);
