// A workspace kind's make tool for the agents (`makeWorkspaceAsAgents`, `agent-make.ts`), through the places test
// plugin's (`src/api/v1/testing/places/worker.ts`), run by a real session's agents on a faux model (`testHarness`): a
// workspace made right below a place where the agents may make one, no row of the maker agents' on it; refused where
// they have no role, and in their session (a session holds no workspaces); Private in its make's commit when its input
// asks (the agents Admin there), shared when not.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type Party,
	type Reference,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	Place,
	TEST_MODEL_PROVIDER,
	TEST_PLACES,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { ThingsStore } from "../../src/things/contract.server.ts";

let t: TestServer;
let h: TestHarness;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;
let by: { readonly kind: "person"; readonly person: Awaited<ReturnType<typeof machineOwner>>["person"] };

before(async () => {
	t = await testServer({ plugins: [TEST_PLACES, TEST_MODEL_PROVIDER] }, context);
	by = { kind: "person", person: (await machineOwner(t, context)).person };
	h = await testHarness(t, { plugins: [TEST_PLACES] }, context);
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

describe("a workspace kind's make tool", () => {
	it("makes a workspace below a place with a role; refuses one without and the session itself", async () => {
		const agents: Party = { kind: "agent", session: sessionOf(h.workspace) };
		const place = async (name: string) =>
			t.host.root(
				async (ctx) =>
					(await makeWorkspace(await ctx.get(Things, {}), Place, { workspace: pi, name, input: {}, by }, ctx))
						.workspace,
				context,
			);
		const [team, none] = [await place("Team"), await place("None")];
		await store.setRole({ workspace: team, party: agents, role: "editor", source: by, by }, context);
		const { workspace } = (await script(
			`return await tools.pi__test_places__place__make({ workspace: "${team}", name: "Docs" });`,
		)) as { workspace: WorkspaceId };
		const line = (await store.workspaces.one.page({ workspace }, 1, context)).items[0]!;
		const rows = await store.roles.at.page({ at: workspace }, 10, context);
		assert.deepEqual(
			[line.parent, line.name, rows.items.find((row) => row.party.kind === "agent")?.role],
			[team, "Docs", undefined],
		);
		assert.deepEqual(
			[
				await script(`return await tools.pi__test_places__place__make({ workspace: "${none}", name: "x" });`),
				await script(
					`return await tools.pi__test_places__place__make({ workspace: "${h.workspace}", name: "x" });`,
				),
			],
			[
				{
					error: `Error: ${none} is no place you have a role in (pi__things__workspace__workspaces lists them; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`,
				},
				{
					error:
						`Error: you may not make pi__test_places__place in ${h.workspace}: ${h.workspace} is a session, which ` +
						`holds no workspaces`,
				},
			],
		);
	});

	it("makes a Private workspace when asked (Admin there), in its make's commit; one not asked is shared", async () => {
		const agents: Party = { kind: "agent", session: sessionOf(h.workspace) };
		const team = await t.host.root(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						Place,
						{ workspace: pi, name: "Team2", input: {}, by },
						ctx,
					)
				).workspace,
			context,
		);
		// Admin there: agents make a Private workspace only where they are Admin of its parent.
		await store.setRole({ workspace: team, party: agents, role: "admin", source: by, by }, context);
		const made = async (code: string) => {
			const answer = (await script(code)) as { workspace?: WorkspaceId; error?: string };
			assert.equal(answer.error, undefined, "the agents' make takes `private`");
			return (await store.workspaces.one.page({ workspace: answer.workspace! }, 1, context)).items[0]!.private;
		};
		assert.deepEqual(
			[
				await made(
					`return await tools.pi__test_places__place__make({ workspace: "${team}", name: "Secret", private: true });`,
				),
				await made(`return await tools.pi__test_places__place__make({ workspace: "${team}", name: "Open" });`),
			],
			[true, false],
			"made Private in its make's commit when asked",
		);
	});
});
