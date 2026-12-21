// The project kind's tools for the agents (`worker.ts`), run by a real session's agents on a faux model (`testHarness`,
// with the coding plugin's worker facet): a project made right below a place where the agents may make one, its
// folder theirs, no role of the maker agents' on it; refused where they have no role; Private in its make's commit
// when asked (`private`, the agents Admin there).

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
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
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";

/** The coding plugin's folder: its worker facet is the session's. */
const CODING = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
let store: TestThings;
let pi: WorkspaceId;
let by: { readonly kind: "person"; readonly person: Awaited<ReturnType<typeof machineOwner>>["person"] };

before(async () => {
	t = await testServer({ plugins: [TEST_PLACES, TEST_MODEL_PROVIDER] }, context);
	by = { kind: "person", person: (await machineOwner(t, context)).person };
	h = await testHarness(t, { plugins: [CODING] }, context);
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

describe("the project make", () => {
	it("makes a project below a place with a role, no role of the agents' on it; refuses one without", async () => {
		const place = async (name: string) =>
			t.host.root(
				async (ctx) =>
					(await makeWorkspace(await ctx.get(Things, {}), Place, { workspace: pi, name, input: {}, by }, ctx))
						.workspace,
				context,
			);
		const [mine, none] = [await place("Mine"), await place("None")];
		const agents = { kind: "agent", session: sessionOf(h.workspace) } as const;
		await store.setRole({ workspace: mine, party: agents, role: "editor", source: by, by }, context);
		const folder = join(t.home, "webshop");
		await mkdir(folder);
		const made = (await script(
			`return await tools.pi__coding__project__make({
				workspace: "${mine}",
				name: "webshop",
				folder: ${JSON.stringify(folder)},
			});`,
		)) as { workspace: WorkspaceId };
		const line = (await store.workspace(made.workspace, context))!;
		const rows = await store.rolesAt(made.workspace, context);
		assert.deepEqual(
			[line.parent, line.name, rows.find((row) => row.party.kind === "agent")?.role],
			[mine, "webshop", undefined],
		);
		assert.deepEqual(
			await script(
				`return await tools.pi__coding__project__make({ workspace: "${none}", name: "x", folder: "/tmp/x" });`,
			),
			{
				error: `Error: ${none} is no place you have a role in (pi__things__workspace__workspaces lists them; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`,
			},
		);
	});

	it("makes a Private project when asked, in its make's commit, where the agents are Admin", async () => {
		const mine = await t.host.root(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						Place,
						{ workspace: pi, name: "Mine2", input: {}, by },
						ctx,
					)
				).workspace,
			context,
		);
		const agents = { kind: "agent", session: sessionOf(h.workspace) } as const;
		await store.setRole({ workspace: mine, party: agents, role: "admin", source: by, by }, context);
		const folder = join(t.home, "secret");
		await mkdir(folder);
		const made = (await script(
			`return await tools.pi__coding__project__make({
				workspace: "${mine}",
				name: "secret",
				folder: ${JSON.stringify(folder)},
				private: true,
			});`,
		)) as { workspace?: WorkspaceId; error?: string };
		assert.equal(made.error, undefined, "the agents' project make takes `private`");
		const line = (await store.workspace(made.workspace!, context))!;
		assert.equal(line.private, true, "the project made Private in its make's commit");
	});
});
