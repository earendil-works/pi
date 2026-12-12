// The Radius model provider the plugin keeps in Pi (`provider-sync.ts`), on a real server against a stand-in Radius,
// signed in through the real plugin: one is made at sign-in with the switch on (named "Radius models", by the owner), none
// with it off; turning it off deletes it and on makes it again under the same id (`thingIdFor`'s), and an owner's hold
// on it, denied meanwhile, works again by itself; deleted by hand it stays deleted and the switch reads off; signed out
// it stays; a provider an owner made by hand is left alone; the switch is an owner's.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sourceKey, type ThingId, until, withTicks } from "@earendil-works/p4/v1";
import { thingIdFor } from "@earendil-works/p4/v1/server";
import { person, thingsStore, within } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { RadiusAccess } from "../contract.server.ts";
import { RadiusModelProvider } from "../contract.ts";
import { ProviderSync } from "../provider-sync.ts";
import { type RadiusWorld, radiusWorld } from "./radius-world.ts";

let w: RadiusWorld;

beforeEach(async () => {
	w = await radiusWorld();
});

afterEach(async () => {
	const errors = [...(w?.t.errors ?? [])];
	await w?.close();
	assert.deepEqual(errors, []);
});

/** A Radius model provider in Pi: its id and name. */
type Provider = { readonly thing: ThingId; readonly name: string };

/** The Radius model providers living in Pi. */
async function providers(): Promise<readonly Provider[]> {
	const store = await thingsStore(w.t.host, context);
	const here = await store.placesIn(w.pi, context);
	return here.filter((place) => place.kind === RadiusModelProvider.name).map(({ thing, name }) => ({ thing, name }));
}

/** Waits until the Radius model providers in Pi pass `done`. */
function providersUntil(done: (now: readonly Provider[]) => boolean): Promise<readonly Provider[]> {
	return eventually(providers, done);
}

/** Turns the switch as the owner, answered once Pi follows it. */
function setModels(on: boolean): Promise<null> {
	return w.managing((account, ctx) => account.setModels({ on }, ctx));
}

/** A pass of the provider sync, waited for: the switch set again to what it is. */
async function settle(): Promise<void> {
	const sync = await w.t.host.get(ProviderSync, {}, context);
	await sync.setOn({ on: sync.on.value }, context);
}

/** Makes a Radius model provider in Pi by hand, as the owner from "+ New". */
function makeByHand(): Promise<ThingId> {
	return w.ownerAtPi(async (pi, ctx) => {
		const make = withTicks(pi, "make")!;
		return (await make.makeThing({ kind: RadiusModelProvider.name, name: "Mine", input: {} }, ctx)).thing;
	});
}

/** Deletes thing `thing` in Pi by hand, as the owner. */
function removeByHand(thing: ThingId): Promise<null> {
	return w.ownerAtPi((pi, ctx) => withTicks(pi, "move")!.removeThing({ thing }, ctx));
}

describe("the Radius model provider kept in Pi", () => {
	it("is made at sign-in with the switch on, named Radius, by the owner", async () => {
		assert.deepEqual(await providers(), [], "none while signed out");
		await w.signIn();
		const [made] = await providersUntil((now) => now.length === 1);
		assert.equal(made?.name, "Radius models");
		const row = await w.t.host.root(async (ctx) => {
			const store = await thingsStore(w.t.host, ctx);
			return await store.thing(made!.thing, ctx);
		}, context);
		assert.equal(sourceKey(row!.madeBy), sourceKey({ kind: "person", person: w.owner.person }), "made by the owner");
		await settle();
		assert.equal((await providers()).length, 1, "exactly one");
	});

	it("is not made with the switch off", async () => {
		await setModels(false);
		await w.signIn();
		await settle();
		assert.deepEqual(await providers(), [], "none with the switch off");
	});

	it("is deleted when the switch is turned off, and made again under the same id when it is turned on", async () => {
		await w.signIn();
		const [first] = await providersUntil((now) => now.length === 1);
		assert.equal(first?.thing, thingIdFor(w.pi, RadiusModelProvider, "models"), "its id derives from its key");
		await w.t.host.root(
			async (ctx) => {
				const held = await ctx.get(RadiusModelProvider.contract, { workspace: w.pi, thing: first!.thing });
				await setModels(false);
				assert.deepEqual(await providers(), [], "deleted when turned off");
				assert.equal(await w.managing(async (account) => account.models.value), false);
				await until(
					held.state,
					(state) => state.kind === "failed" && state.cause.kind === "denied",
					within("the owner's hold denied", ctx),
				);
				await setModels(true);
				const [again] = await providersUntil((now) => now.length === 1);
				assert.equal(again?.thing, first?.thing, "made again under the same id");
				await until(held.state, (state) => state.kind === "live", within("the owner's hold works again", ctx));
			},
			context,
			{ principal: w.owner },
		);
	});

	it("stays deleted once deleted by hand, and the switch reads off", async () => {
		await w.signIn();
		const [made] = await providersUntil((now) => now.length === 1);
		await removeByHand(made!.thing);
		await w.managing((account, ctx) =>
			until(account.models, (on) => !on, within("the switch turned off by the delete", ctx)),
		);
		await settle();
		assert.deepEqual(await providers(), [], "not made again");
	});

	it("stays while signed out", async () => {
		await w.signIn();
		const [made] = await providersUntil((now) => now.length === 1);
		await w.managing((account, ctx) => account.signOut({}, ctx));
		await until(
			await w.t.host.registry(RadiusAccess, context),
			(now) => now === undefined,
			within("signed out", context),
		);
		await settle();
		assert.deepEqual(await providers(), [made], "the provider stays");
	});

	it("leaves a provider an owner made by hand alone", async () => {
		await w.signIn();
		await providersUntil((now) => now.length === 1);
		const mine = await makeByHand();
		await setModels(false);
		assert.deepEqual(
			(await providers()).map((one) => one.thing),
			[mine],
			"only the plugin's own one goes",
		);
		await setModels(true);
		await providersUntil((now) => now.length === 2);
		await removeByHand(mine);
		await providersUntil((now) => now.length === 1);
		assert.equal(await w.managing(async (account) => account.models.value), true, "the switch stays on");
	});
});

describe("who may turn the model switch", () => {
	it("is an owner: an Admin who is no owner reads it and is refused turning it", async () => {
		const admin = await person(w.t, { name: "Ada", in: [w.pi], role: "admin" }, context);
		await assert.rejects(
			w.managing((account, ctx) => account.setModels({ on: false }, ctx), admin),
			(error: { code?: string; details?: { message?: { key?: string } } }) =>
				error.code === "forbidden" && error.details?.message?.key === "ownerOnlyModels",
			"the model switch is an owner's",
		);
		assert.equal(await w.managing(async (account) => account.models.value, admin), true, "an Admin reads it");
	});
});
