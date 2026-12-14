// Where a session with many subagents works, at bounded cost: the MCP worker's `workLocations` locates the main
// conversation alone and reads the rest from the subagent registry once (it ran `locate` for every active subagent on
// every commit, each a scan of the whole registry: a session with 737 subagents spent seconds per start in it), and
// `ownLocation` finds a subagent by its conversation through an index built once per registry snapshot.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ConversationId, DocumentReader } from "@earendil-works/pi-durable";
import { BACKGROUND_CONTEXT, type Location } from "@p2/app/v1";
import { workLocations } from "../../plugins/mcp/worker.ts";
import { InheritedLocation, type SubagentState, Subagents } from "../../plugins/subagents/contract.worker.ts";
import { ownLocation } from "../../plugins/subagents/tools.ts";

const SESSION: Location = { env: null, cwd: "/work" };
const OWN: Location[] = [
	{ env: null, cwd: "/work/tree-a" },
	{ env: "gpu", cwd: "/home/me/run" },
	{ env: null, cwd: "/work/tree-b" },
];

/**
 * 500 subagents (conversations 2 to 501): every 50th works at one of `OWN` (in turn), every 7th of those archived; the
 * rest follow the session. Conversation 600 is a one-shot agent with an inherited location.
 */
function registry(): SubagentState {
	const agents: SubagentState["agents"] = {};
	for (let index = 0; index < 500; index++) {
		const conversationId = (index + 2) as ConversationId;
		const own = index % 50 === 0 ? OWN[(index / 50) % OWN.length] : undefined;
		agents[`agent-${index}`] = {
			conversationId,
			model: "faux/faux-1",
			thinkingLevel: "off",
			tools: [],
			reported: [],
			...(own ? { location: own } : {}),
			...(own && index % 350 === 0 && index > 0 ? { archived: true as const } : {}),
		};
	}
	return { agents, reporters: {} };
}

/** A reader of one registry snapshot (the same object at every read, as Durable's immutable snapshots are). */
function reader(state: SubagentState) {
	const reads = { registry: 0, inherited: 0 };
	const read = {
		snapshot: async (token: unknown, key: unknown) => {
			if (token === Subagents) {
				reads.registry++;
				return state;
			}
			if (token === InheritedLocation) {
				reads.inherited++;
				return key === 600 ? { location: { env: "gpu", cwd: "/home/me/agent" } } : undefined;
			}
			return undefined;
		},
		snapshotAsOf: async () => undefined,
	} as unknown as DocumentReader;
	return { read, reads };
}

describe("locations of a session with 500 subagents", () => {
	it("workLocations locates the main conversation only and reads the registry once", async () => {
		const { read, reads } = reader(registry());
		const located: ConversationId[] = [];
		const environments = {
			locate: async (id: ConversationId) => {
				located.push(id);
				return SESSION;
			},
		};
		const locations = await workLocations(read as never, environments, BACKGROUND_CONTEXT);
		assert.deepEqual(located, [1]);
		assert.equal(reads.registry, 1);
		// The session's, then each distinct own location of an active subagent, in registry order.
		assert.deepEqual(locations, [SESSION, ...OWN]);
	});

	it("leaves out an archived subagent's own location when no active one works there", async () => {
		const state = registry();
		const lonely: Location = { env: "slayer", cwd: "/home/me/archived" };
		state.agents["agent-x"] = {
			conversationId: 900 as ConversationId,
			model: "faux/faux-1",
			thinkingLevel: "off",
			tools: [],
			reported: [],
			location: lonely,
			archived: true,
		};
		const locations = await workLocations(
			reader(state).read as never,
			{ locate: async () => SESSION },
			BACKGROUND_CONTEXT,
		);
		assert(!locations.some((location) => location.cwd === lonely.cwd));
	});

	it("ownLocation: a subagent's own location, a follower's none, a one-shot agent's inherited one", async () => {
		const { read, reads } = reader(registry());
		assert.deepEqual(await ownLocation(read, 2 as ConversationId, BACKGROUND_CONTEXT), OWN[0]);
		assert.deepEqual(await ownLocation(read, 52 as ConversationId, BACKGROUND_CONTEXT), OWN[1]);
		assert.equal(await ownLocation(read, 3 as ConversationId, BACKGROUND_CONTEXT), undefined);
		assert.deepEqual(await ownLocation(read, 600 as ConversationId, BACKGROUND_CONTEXT), {
			env: "gpu",
			cwd: "/home/me/agent",
		});
		assert.equal(await ownLocation(read, 1 as ConversationId, BACKGROUND_CONTEXT), undefined);
		// Every lookup of all 500 reads the registry once each and the inherited location only of those without one.
		reads.registry = 0;
		reads.inherited = 0;
		for (let conversation = 2; conversation < 502; conversation++)
			await ownLocation(read, conversation as ConversationId, BACKGROUND_CONTEXT);
		assert.equal(reads.registry, 500);
		assert.equal(reads.inherited, 490);
	});
});
