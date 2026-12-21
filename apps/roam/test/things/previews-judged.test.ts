// The confirmations' previews follow a thing's judgement (`world.ts`, `#previews`; target §4 "What follows a
// judgement"): an open `InviteAgents` (a session's agents' machines on the invite sheet) drops a machine while what it
// runs is being judged again, and lists it again once settled.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	editor,
	InviteAgents,
	obj,
	plugin,
	str,
	until,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { Things, thingInterface, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { TestSession } from "./kinds.ts";
import { world } from "./world.ts";

const names = plugin("test");

/** An interface the session's agents work on. */
const Machine = names.interface("judged-machine", { version: 1, ticks: {} });

/** A machine whose runs device policy judges (a URL): Use for Viewers, the agents' Participant included. */
const Server = names.thing("judged-server", {
	version: 1,
	implements: Machine,
	make: { atLeast: editor },
	input: obj({ url: str() }),
	ticks: { use: { label: { namespace: "test", key: "use", params: [] }, atLeast: viewer } },
});

const SERVER = {
	name: "roam-test-judged-server",
	facet: defineFacet((host) => {
		thingInterface(host, Machine);
		thingServer(host, Server, {
			policy: {
				restrict: {
					runs: {
						prepared: obj({ url: str() }),
						prepare: async ({ url }) => ({ url }),
						runsOf: ({ url }) => ({ kind: "url", url }),
						recover: async () => {},
					},
				},
			},
			implement: () => ({}),
		});
	}),
};

describe("the confirmations' previews and a thing's judgement", () => {
	it("an open InviteAgents drops the agents' machine while it is judged again, and lists it once settled", async () => {
		const w = await world(context, [SERVER]);
		try {
			const store = await w.host.get(ThingsStore, {}, context);
			const things = await w.host.get(Things, {}, context);
			const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
			const by = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
			const session = await store.makeWorkspace(
				{ workspace: pi, kind: TestSession.name, input: {}, name: "Session", by },
				context,
			);
			const runs = { kind: "url", url: "https://a.test/" } as const;
			const thing = await store.make(
				{ workspace: session, kind: Server.name, input: { url: runs.url }, name: "Server", by },
				context,
			);
			const first = await things.markRuns({ thing }, context);
			await things.settleRuns({ thing, token: first.token, current: { kind: "known", runs } }, context);
			const owner = await store.machineOwner({}, context);
			await w.host.root(
				async (ctx) => {
					const ref = await ctx.get(InviteAgents, { workspace: session, agentsOn: Machine.name });
					(await ref.agents.watch(ctx)).start(async () => {});
					await until(ref.agents, (v) => v.rows.some((row) => row.thing === thing), within("listed", ctx));
					const { token } = await things.markRuns({ thing }, context);
					assert.equal(ref.agents.value.rows.length, 0, "none while marked");
					await things.settleRuns({ thing, token, current: { kind: "known", runs } }, context);
					assert.equal(ref.agents.value.rows.length, 1, "back once settled");
				},
				context,
				{ principal: { kind: "person", person: owner.person, name: "Ann" } },
			);
		} finally {
			await w.close(context);
		}
	});
});
