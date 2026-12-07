// Every code-mode tool a session's agent gets is named under its kind's or interface's agent form (target §6, names):
// a worker with the built-in plugins' worker facets, the recipes' and the harness probe's (`testHarness`, on a faux
// model) installs every tool its plugins give with no name check reported, and each tool behind code mode reads back
// (`toolOfAgent`) to a declared kind, workspace kind or interface (or the `Workspace` contract, the things plugin's own
// extension): a tool left out fails here, not only in a report line.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, kindOfAgent, toolOfAgent, Workspace } from "@earendil-works/p4/v1";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/p4/v1/testing";
import { ThingKindsView } from "../plugins/things/kinds-view.ts";

/** A plugin's folder, from `apps/p4`. */
const folder = (path: string) => fileURLToPath(new URL(`../${path}/`, import.meta.url));

/** The built-in plugins whose worker facets give the agent tools, besides the base's (things, harness, sessions). */
const BUILT_IN = [
	"plugins/notes",
	"plugins/tools",
	"plugins/coding",
	"plugins/providers",
	"plugins/environments",
	"plugins/prompt",
].map(folder);

/** The recipes' and the probe's: the test server loads them besides the built-in ones. */
const ADDED = ["docs/recipes/rc-tally", "docs/recipes/rc-gauge", "test/plugins/harness-probe"].map(folder);

let t: TestServer;
let h: TestHarness;

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER, ...ADDED] }, context);
	h = await testHarness(t, { plugins: [...BUILT_IN, ...ADDED] }, context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

describe("the agent's tool names", () => {
	it("are each under a declared kind's, workspace kind's or interface's agent form, none left out or reported", async () => {
		const harness = await h.harness(context);
		const agent = await (await harness.durable.root(context)).agent(context);
		const kinds = await t.host.root(async (ctx) => {
			const view = await ctx.get(ThingKindsView, {});
			return new Set([
				...Object.keys(view.kinds.value),
				...Object.keys(view.workspaceKinds.value),
				...Object.keys(view.interfaces.value),
				Workspace.name,
			]);
		}, context);
		const behind = agent.callable
			.map(({ name }) => name)
			.filter((name) => name !== "codemode" && !agent.tools.some((tool) => tool.name === name));
		const unnamed = behind.filter((name) => {
			const parts = toolOfAgent(name);
			const kind = parts === undefined ? undefined : kindOfAgent(agentFormOf(name));
			return kind === undefined || !kinds.has(kind);
		});
		assert.deepEqual(unnamed, []);
		// The kinds' tools are there (the tally's, the notes', the session's, the project's).
		for (const name of [
			"acme__tally__tally__add",
			"p4__notes__notes__make",
			"p4__sessions__session__make",
			"p4__coding__project__make",
			"p4__things__workspace__things",
		])
			assert.ok(behind.includes(name), `${name} among ${behind.join(", ")}`);
		assert.deepEqual([h.errors, t.errors], [[], []]);
	});
});

/** A tool's agent form: its name up to its last `__`. */
function agentFormOf(tool: string): string {
	return tool.slice(0, tool.lastIndexOf("__"));
}
