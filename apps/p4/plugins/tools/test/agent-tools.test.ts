// The coding tools kind's tools for the agents (`agent-tools.ts`), run by a real session's agents on a faux model
// (`testHarness`, with the tools plugin's worker facet). A session's own agents (Editor of their session) read the
// coding tools in effect (Pi's seeded ones) but may neither switch them nor make their own (both need Admin for
// agents), each refused with its fix. Agents Admin of their session make their own there: `in-effect`, and the
// agent's tools lack the one switched off at once; `switch` turns it back on; a make at a place off the session's path
// is `elsewhere`.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type Party,
	Plain,
	type Reference,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import {
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/p4/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/p4/v1/worker";
import { eventually } from "../../../test/until.ts";
import { ThingsStore } from "../../things/contract.server.ts";

/** The tools plugin's folder: its worker facet is the session's. */
const TOOLS = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;
let by: { readonly kind: "person"; readonly person: Awaited<ReturnType<typeof machineOwner>>["person"] };

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	by = { kind: "person", person: (await machineOwner(t, context)).person };
	h = await testHarness(t, { plugins: [TOOLS] }, context);
	store = await t.host.get(ThingsStore, {}, context);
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
	return JSON.parse(text.slice(text.indexOf(text.includes("[") && text.indexOf("[") < text.indexOf("{") ? "[" : "{")));
}

/** The direct coding tools the agent is offered now, sorted. */
async function offered(): Promise<string[]> {
	const harness = await h.harness(context);
	const agent = await (await harness.durable.root(context)).agent(context);
	return agent.tools
		.map(({ name }) => name)
		.filter((name) => ["read", "write", "edit", "bash"].includes(name))
		.sort();
}

describe("the coding tools' tools", () => {
	it("let a session's own agents read the coding tools in effect, never switch or make them", async () => {
		const [pis] = (await script(
			'return (await tools.p4__things__workspace__things({ kind: "p4__tools__coding" })).filter((r) => r.inEffect);',
		)) as { thing: string }[];
		assert.ok(pis !== undefined);
		assert.deepEqual(await script(`return await tools.p4__tools__coding__read({ codingTools: "${pis.thing}" });`), {
			disabled: [],
		});
		assert.deepEqual(
			[
				await script(
					`return await tools.p4__tools__coding__switch({ codingTools: "${pis.thing}", tool: "bash", on: false });`,
				),
				await script('return await tools.p4__tools__coding__make({ disabled: ["bash"] });'),
			],
			[
				{ error: `Error: you may read ${pis.thing} but not edit it (ask a person for a role there)` },
				{
					error: `Error: you may not make p4__tools__coding in ${h.workspace}: making it needs Admin there (agents); if one lives there already, edit it (p4__things__workspace__things)`,
				},
			],
		);
	});

	it("make their own as Admins: in effect at once without the tool switched off, switched back on; elsewhere off the path", async () => {
		await store.setRole({ workspace: h.workspace, party: agents(), role: "admin", source: by, by }, context);
		const made = (await script('return await tools.p4__tools__coding__make({ disabled: ["bash"] });')) as {
			codingTools: string;
			applies: string;
		};
		assert.equal(made.applies, "in-effect");
		assert.deepEqual(await offered(), ["edit", "read", "write"]);
		assert.deepEqual(
			await script(
				`return await tools.p4__tools__coding__switch({ codingTools: "${made.codingTools}", tool: "bash", on: true });`,
			),
			{ disabled: [] },
		);
		await eventually(offered, (tools) => tools.includes("bash"));
		// Off the session's path: no wait.
		const off = await t.host.root(
			async (ctx) =>
				(await makeWorkspace(await ctx.get(Things, {}), Plain, { workspace: pi, name: "Off", input: {}, by }, ctx))
					.workspace,
			context,
		);
		await store.setRole({ workspace: off, party: agents(), role: "admin", source: by, by }, context);
		const elsewhere = (await script(`return await tools.p4__tools__coding__make({ workspace: "${off}" });`)) as {
			applies: string;
		};
		assert.equal(elsewhere.applies, "elsewhere");
	});
});
