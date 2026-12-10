// `Me` (`me-object.ts`): a person's name and owner flag, live from the things store (their sign-in's name while their
// row is gone); a session's agent as itself; the server holds none.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, isChordError, type Reference } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { Me } from "../../src/things/me.ts";
import { type World, world } from "./world.ts";

let w: World;
let store: Reference<typeof ThingsStore>;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
});

afterEach(() => w.close(context));

describe("Me", () => {
	it("is a person's name and owner flag now, and an agent as itself; the server is refused", async () => {
		const owner = await store.machineOwner({}, context);
		const me = await w.host.root(async (ctx) => (await ctx.get(Me, {})).me.value, context, {
			principal: { kind: "person", person: owner.person, name: "from the sign-in" },
		});
		assert.deepEqual(me, { kind: "person", person: owner.person, name: "Ann", owner: true });
		const gone = await w.host.root(async (ctx) => (await ctx.get(Me, {})).me.value, context, {
			principal: { kind: "person", person: ids.person("nobody"), name: "Nobody" },
		});
		assert.deepEqual(gone, { kind: "person", person: "nobody", name: "Nobody", owner: false });
		const agent = await w.host.root(async (ctx) => (await ctx.get(Me, {})).me.value, context, {
			principal: { kind: "worker", session: ids.session("s1") },
		});
		assert.deepEqual(agent, { kind: "agent", session: ids.session("s1") });
		await assert.rejects(
			w.host.get(Me, {}, context, { readyTimeout: 500 }),
			(error: unknown) => isChordError(error) && error.code === "forbidden",
		);
	});
});
