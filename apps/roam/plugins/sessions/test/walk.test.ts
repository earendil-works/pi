// The end-to-end walk (ERNDL-1250 test 18, moved here from ERNDL-1252): a real Pi Roam server with the built-in plugins
// and the walk's test plugin (a model provider kind whose part gives a faux provider scripted with the document tools'
// turn); a session made in a workspace with a document and the provider there; a send to its agent starts its worker
// (the route's real paths: `SessionAccess`, the session's own agent thing), the model runs the script through code
// mode on the document kind's real tools, as the session's agent: Groceries' text becomes Eggs. The session's
// agents are made Viewers of their session while the script waits between its two writes: the document kind's tools
// stay offered (they act through `getThing`: their list doesn't follow grants), and the second write's call is refused
// with its fix (the first write kept, the script failing there). The run still answers: demoting a session's own agents
// mid-run doesn't end its turn.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, sessionOf, until, withTicks } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ModelProviderV2 } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
	owner,
	Place,
	TEST_PLACES,
	type TestServer,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { Walk, WalkGate, WalkProvider } from "../../../test/plugins/walk/contract.ts";
import { SessionWorkspace } from "../contract.ts";
import { AgentStore } from "../store.ts";

const WALK = fileURLToPath(new URL("../../../test/plugins/walk/", import.meta.url));

/** Who makes the walk's things: the walk plugin. */
const BY = { kind: "plugin", plugin: ids.plugin("roam-test-walk") } as const;

let t: TestServer;

before(async () => {
	t = await testServer({ plugins: [TEST_PLACES, WALK] }, context);
});

after(() => t?.close(context));

describe("the end-to-end walk", () => {
	it("a send starts the worker; the script writes as the session's agent until its Write is taken back", async () => {
		await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const store = await thingsStore(t.host, ctx);
			const pi = await things.pi({}, ctx);
			const { workspace: home } = await makeWorkspace(
				things,
				Place,
				{ workspace: pi, name: "Home", input: {}, by: BY },
				ctx,
			);
			const { thing: groceries } = await makeThing(
				things,
				DocumentKind,
				{ workspace: home, name: "Groceries", input: {}, by: BY },
				ctx,
			);
			const { thing: provider } = await makeThing(
				things,
				WalkProvider,
				{ workspace: home, name: "Faux", input: {}, by: BY },
				ctx,
			);
			const { workspace } = await makeWorkspace(
				things,
				SessionWorkspace,
				{ workspace: home, name: "Errands", input: { model: null, location: null }, by: BY },
				ctx,
			);
			const session = sessionOf(workspace);
			// The walk's provider is no model provider the providers plugin lists (a kind's part gives it to the harness):
			// its model is chosen in the agent thing's store, past the check of offered models.
			const agents = await ctx.get(AgentStore, {});
			const [row] = (await agents.agents.ofSession.page({ session }, 1, ctx)).items;
			// Named as a model provider: the agent thing's store takes it unchecked.
			const named = ids.thing(provider, ModelProviderV2);
			await agents.setModel(
				{ agentThing: row!.agentThing, model: { provider: named, model: ids.model("m1"), thinking: "off" } },
				ctx,
			);
			const walk = await ctx.get(Walk, { session });
			const gate = await ctx.get(WalkGate, {});
			const sent = walk.send({ text: "Add eggs and coffee to Groceries.", document: groceries }, ctx);
			await until(gate.entered, (entered) => entered, within("the script at the gate", ctx));
			const before = await walk.documentTools(ctx);
			// The session's agents made Viewers of their session: Groceries, from above, read only to them (rule (c)).
			await store.setRole(
				{ workspace: session, party: { kind: "agent", session }, role: "viewer", source: BY, by: BY },
				ctx,
			);
			// The document kind's tools are the same: what the agents may do is the server's answer at each call.
			const documentTools = [
				"pi__markdown_documents__document__edit",
				"pi__markdown_documents__document__make",
				"pi__markdown_documents__document__read",
				"pi__markdown_documents__document__write",
			];
			assert.deepEqual([before, await walk.documentTools(ctx)], [documentTools, documentTools]);
			await gate.open(ctx);
			const { status, tool } = await sent;
			// Demoting the session's own agents mid-run doesn't end the turn: the providers stay while the pair loads.
			assert.equal(status, "done");
			assert.match(
				tool,
				new RegExp(
					`you may read ${groceries} but not write it \\(pi__things__workspace__ask_elevation asks for Admin for your session or a place above it\\)`,
				),
			);
			assert.match(
				tool,
				/pi__markdown_documents__document__write \(ok\), walk__wait \(ok\), pi__markdown_documents__document__write \(error\)/,
			);
			// The document as its owner reads it: the first write's text, the second refused.
			const now = await t.host.root(
				async (octx) => {
					const ref = await octx.get(DocumentKind.contract, { workspace: home, thing: groceries });
					try {
						return await withTicks(ref, "read")!.readText({}, octx);
					} finally {
						ref.release();
					}
				},
				ctx,
				{ principal: await owner(t, ctx) },
			);
			assert.equal(now.markdown, "Eggs");
		}, context);
	});
});
