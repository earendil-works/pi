// The end-to-end walk (ERNDL-1250 test 18, moved here from ERNDL-1252): a real p4 server with the built-in plugins
// and the walk's test plugin (a model provider kind whose part gives a faux provider scripted with the notes tools'
// turn); a session made in a workspace with a notebook and the provider there; a send to its agent starts its worker
// (the route's real paths: `SessionAccess`, the session's own agent thing), the model runs the script through code
// mode on the notes plugin's real part, as the session's agent: Groceries gets Eggs, written by the session's agent
// party. The session's agents are made Viewers of their session while the script waits between its two writes: the
// holding republishes the notebook read-only and the notes part offers no write (once the session's pair, loading
// while Chord admits it again, is live), so the agent's tools have no `p4__notes__notes__write`; the gate opens only
// then, and the script, holding the old tool list, is refused at its second write's call (the first note kept, the
// script failing there). The run still answers: demoting a session's own agents mid-run doesn't end its turn.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, ModelProviderV1, Plain, sessionOf, until } from "@earendil-works/p4/v1";
import { makeThing, makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import { ids, type TestServer, testServer } from "@earendil-works/p4/v1/testing";
import { Walk, WalkGate, WalkProvider } from "../../../test/plugins/walk/contract.ts";
import { eventually, within } from "../../../test/until.ts";
import { NotesKind } from "../../notes/contract.ts";
import { NotesStore } from "../../notes/store.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { SessionWorkspace } from "../contract.ts";
import { AgentStore } from "../store.ts";

const WALK = fileURLToPath(new URL("../../../test/plugins/walk/", import.meta.url));

/** Who makes the walk's things: the walk plugin. */
const BY = { kind: "plugin", plugin: ids.plugin("p4-test-walk") } as const;

let t: TestServer;

before(async () => {
	t = await testServer({ plugins: [WALK] }, context);
});

after(() => t?.close(context));

describe("the end-to-end walk", () => {
	it("a send starts the worker; the script writes as the session's agent until its Write is taken back", async () => {
		await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const store = await ctx.get(ThingsStore, {});
			const pi = await things.pi({}, ctx);
			const { workspace: home } = await makeWorkspace(
				things,
				Plain,
				{ workspace: pi, name: "Home", input: {}, by: BY },
				ctx,
			);
			const { thing: groceries } = await makeThing(
				things,
				NotesKind,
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
			const named = ids.thing(provider, ModelProviderV1);
			await agents.setModel(
				{ agentThing: row!.agentThing, model: { provider: named, model: ids.model("m1"), thinking: "off" } },
				ctx,
			);
			const walk = await ctx.get(Walk, { session });
			const gate = await ctx.get(WalkGate, {});
			const sent = walk.send({ text: "Add eggs and coffee to Groceries.", notebook: groceries }, ctx);
			await until(gate.entered, (entered) => entered, within("the script at the gate", ctx));
			const before = await walk.notesTools(ctx);
			// The session's agents made Viewers of their session: Groceries, from above, read only to them (rule (c)).
			await store.setRole(
				{ workspace: session, party: { kind: "agent", session }, role: "viewer", source: BY, by: BY },
				ctx,
			);
			// The holding republishes the notebook as read-only: the notes part offers no write any more, once the pair,
			// loading while Chord admits the agents again, is live. Only then the gate opens, so the script holding the
			// old tool list is refused at its second write's call by the harness (its first stays done).
			const demoted = await eventually(
				() => walk.notesTools(ctx),
				(tools) => !tools.includes("p4__notes__notes__write"),
			);
			assert.deepEqual(
				[before, demoted],
				[
					["p4__notes__notes__list", "p4__notes__notes__read", "p4__notes__notes__write"],
					["p4__notes__notes__list", "p4__notes__notes__read"],
				],
			);
			await gate.open(ctx);
			const { status, tool } = await sent;
			// Demoting the session's own agents mid-run doesn't end the turn: the providers stay while the pair loads.
			assert.equal(status, "done");
			assert.match(tool, /Tool p4__notes__notes__write is not available/);
			assert.match(tool, /p4__notes__notes__write \(ok\), walk__wait \(ok\), p4__notes__notes__write \(error\)/);
			const notes = await (await ctx.get(NotesStore, {})).notes.ofNotebook.page(
				{ notebook: groceries, order: "newest" },
				10,
				ctx,
			);
			assert.deepEqual(
				notes.items.map(({ text, author }) => [text, author]),
				[["Eggs", { kind: "agent", session }]],
			);
		}, context);
	});
});
