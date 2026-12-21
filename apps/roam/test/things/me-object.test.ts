// `Me` (`me-object.ts`): a person's name and owner flag, live from the things store (their sign-in's name while their
// row is gone, following the flag as an owner gives or takes it); a session's agent as itself; the server holds none.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, isChordError, type Reference, until } from "@earendil-works/pi-roam/v1";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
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

	it("follows the owner flag as it is given and taken", async () => {
		const leo = await store.createPerson({ name: "Leo", madeBy: { kind: "manual" } }, context);
		await w.host.root(
			async (ctx) => {
				const me = (await ctx.get(Me, {})).me;
				await store.setOwner({ person: leo, owner: true }, context);
				await until(me, (now) => now.kind === "person" && now.owner, within("made an owner", ctx));
				await store.setOwner({ person: leo, owner: false }, context);
				await until(me, (now) => now.kind === "person" && !now.owner, within("removed as owner", ctx));
			},
			context,
			{ principal: { kind: "person", person: leo, name: "Leo" } },
		);
	});
});
