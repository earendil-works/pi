// The owner check for objects outside the things layer (`owner-access.ts`, target §10): `OwnerAccess` answers a
// person's owner flag from their row (the machine's owner has it, a person made later has not, a session's agent and
// the server never), and `admitOwner` admits an owner-only object for the owners alone; both follow the flag live as an
// owner gives it to a person or takes it (`setOwner`): a held object is denied once it is taken.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	int,
	isChordError,
	obj,
	type PiRoamPrincipal,
	plugin,
	type Reference,
	Server,
	type Source,
	until,
} from "@earendil-works/pi-roam/v1";
import { admitOwner, callerKey, OwnerAccess } from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { type World, world } from "./world.ts";

const testNames = plugin("test");

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** An owner-only object, as `pi.control.plugins` is one. */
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
let owner: PiRoamPrincipal;

beforeEach(async () => {
	w = await world(context, [OWNERS_ONLY]);
	store = await w.host.get(ThingsStore, {}, context);
	const { person, name } = await store.machineOwner({}, context);
	owner = { kind: "person", person: person, name };
});

afterEach(() => w.close(context));

/** Whether `principal` holds `OwnersOnly` (`true`), or is refused `forbidden` (`false`). */
function admitted(principal: PiRoamPrincipal): Promise<boolean> {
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
async function ownerFlag(principal: PiRoamPrincipal): Promise<boolean> {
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

describe("the owner check follows the flag", () => {
	it("admits a person made an owner, live, and denies their held object once the flag is taken", async () => {
		const id = await store.createPerson({ name: "Leo", madeBy: BY }, context);
		const leo: PiRoamPrincipal = { kind: "person", person: id, name: "Leo" };
		const access = await w.host.get(OwnerAccess, { callerKey: callerKey(leo) }, context);
		assert.equal(access.owner.value, false);
		await store.setOwner({ person: id, owner: true }, context);
		await until(access.owner, (owner) => owner, within("the flag given", context));
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(OwnersOnly, {}, { readyTimeout: 500 });
				assert.equal(ref.n.value, 1);
				await store.setOwner({ person: id, owner: false }, context);
				await until(
					ref.state,
					(state) => state.kind === "failed" && state.cause.kind === "denied",
					within("the held object denied", ctx),
				);
			},
			context,
			{ principal: leo },
		);
		assert.equal(access.owner.value, false);
		assert.equal(await admitted(leo), false);
	});
});
