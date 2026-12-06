// The owner check for objects outside the things layer (`owner-access.ts`, target §10): `OwnerAccess` answers a
// person's owner flag from their row (the machine's owner has it, a person made later has not, a session's agent and
// the server never), and `admitOwner` admits an owner-only object for the owner alone.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	int,
	isChordError,
	obj,
	type P4Principal,
	plugin,
	type Reference,
	Server,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { OwnerAccess, ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { admitOwner } from "../owner-access.ts";
import { type World, world } from "./world.ts";

const testNames = plugin("test");

const BY: Source = { kind: "plugin", plugin: ids.plugin("test") };

/** An owner-only object, as `@earendil-works/p4-control.plugins` is one. */
const OwnersOnly = testNames.remote("owners-only", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { n: int() },
});

/** The test plugin serving `OwnersOnly` with `admitOwner`. */
const OWNERS_ONLY = {
	name: "test-owners-only",
	facet: defineFacet((host) => host.serve(OwnersOnly, () => ({ n: constant(1) }), { admit: admitOwner })),
};

let w: World;
let store: Reference<typeof ThingsStore>;
let owner: P4Principal;

beforeEach(async () => {
	w = await world(context, [OWNERS_ONLY]);
	store = await w.host.get(ThingsStore, {}, context);
	const { person, name } = await store.machineOwner({}, context);
	owner = { kind: "person", person: person, name };
});

afterEach(() => w.close(context));

/** Whether `principal` holds `OwnersOnly` (`true`), or is refused `forbidden` (`false`). */
function admitted(principal: P4Principal): Promise<boolean> {
	return w.host.root(
		async (ctx) => {
			try {
				const ref = await ctx.get(OwnersOnly, {}, { readyTimeout: 500 });
				return ref.n.value === 1;
			} catch (error) {
				if (isChordError(error) && error.code === "forbidden") return false;
				throw error;
			}
		},
		context,
		{ principal },
	);
}

/** `OwnerAccess`' answer for `principal`, as the server's admission asks it. */
async function ownerFlag(principal: P4Principal): Promise<boolean> {
	return (await w.host.get(OwnerAccess, { callerKey: callerKey(principal) }, context)).owner.value;
}

describe("the owner check", () => {
	it("answers the machine owner's flag, and none for a person made later, an agent or the server", async () => {
		const id = await store.createPerson({ name: "Leo", madeBy: BY }, context);
		assert.equal(await ownerFlag(owner), true);
		assert.equal(await ownerFlag({ kind: "person", person: id, name: "Leo" }), false);
		assert.equal(await ownerFlag({ kind: "person", person: ids.person("nobody"), name: "Nobody" }), false);
		assert.equal(await ownerFlag({ kind: "worker", session: ids.session("s1") }), false);
		assert.equal(await ownerFlag({ kind: "server" }), false);
	});

	it("admits an owner-only object for the owner, and refuses every other person, an agent and the server", async () => {
		const id = await store.createPerson({ name: "Leo", madeBy: BY }, context);
		assert.equal(await admitted(owner), true);
		assert.equal(await admitted({ kind: "person", person: id, name: "Leo" }), false);
		assert.equal(await admitted({ kind: "worker", session: ids.session("s1") }), false);
		assert.equal(await admitted({ kind: "server" }), false);
	});
});
