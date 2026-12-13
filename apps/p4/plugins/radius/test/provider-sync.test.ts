// The plugin's linked Radius model provider: the owner's switch, a stable id even after deletion by hand, and a
// sign-in that belongs to Global Radius, never to the linked provider or to an independent Radius login.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type IdOf, sourceKey, until, withTicks } from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { thingIdFor } from "@earendil-works/p4/v1/server";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import { RadiusCredentials } from "@earendil-works/p4/v1/server/providers";
import { person, refused, thingsStore, within } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { RADIUS_PROVIDER, RadiusLogin } from "../own.ts";
import { radiusPlugin } from "../plugin.ts";
import { MODELS_KEY } from "../provider-sync.ts";
import { BEARER } from "./radius.ts";
import { accessUntil, type RadiusWorld, radiusWorld } from "./radius-world.ts";

let w: RadiusWorld;
let linked: IdOf<typeof RadiusLogin>;

beforeEach(async () => {
	w = await radiusWorld();
	linked = thingIdFor(w.pi, RadiusLogin, MODELS_KEY);
});

afterEach(async () => {
	const errors = [...(w?.t.errors ?? [])];
	await w?.close();
	assert.deepEqual(errors, []);
});

/** The Radius providers in Global, with names as a picker shows them. */
async function providers() {
	const store = await thingsStore(w.t.host, context);
	const here = await store.placesIn(w.pi, context);
	return here.filter((place) => place.kind === RadiusLogin.name).map(({ thing, name }) => ({ thing, name }));
}

/** The linked provider as soon as the sign-in's pass made it. */
async function waitForLink() {
	const found = await eventually(providers, (rows) => rows.some((row) => row.thing === linked));
	assert.deepEqual(found, [{ thing: linked, name: "Radius models" }], "one linked provider");
}

/** An independent API-key sign-in ready to use on a Radius model provider. */
function standaloneAttempt() {
	return w.t.host.root(async (ctx) => {
		const signIns = await ctx.get(CredentialSignIns, { person: w.owner.person });
		return signIns.hold({ flow: flowOf(RadiusLogin), credential: { type: "api_key", key: "standalone" } }, ctx);
	}, context);
}

describe("the model provider linked to Global Radius", () => {
	it("is made at sign-in by default and uses the credential of the seeded thing", async () => {
		assert.equal(await w.managing(async (account) => account.models.value), true, "models default on");
		assert.deepEqual(await providers(), [], "none before sign-in");
		await w.signIn();
		await waitForLink();
		const store = await thingsStore(w.t.host, context);
		const made = await store.thing(linked, context);
		assert.equal(sourceKey(made!.madeBy), sourceKey({ kind: "plugin", plugin: radiusPlugin.name }));
		await w.t.host.root(async (ctx) => {
			const credentials = await ctx.get(RadiusCredentials, {});
			assert.equal(credentials.current.value?.status, "signedIn", "Global Radius owns the credential");
			const ref = await ctx.get(RadiusLogin.contract, { workspace: w.pi, thing: linked });
			assert.deepEqual(ref.source.value, { kind: "radius" });
			assert.equal(ref.info.value.providerType, RADIUS_PROVIDER);
			assert.equal(ref.info.value.status, "signedIn");
			assert.equal(ref.info.value.method, "oauth");
			assert.equal((await ref.authorize!({}, ctx)).auth.apiKey, BEARER);
			await w.managing((account, ctx) => account.signOut({}, ctx));
			assert.equal(credentials.current.value, null, "sign-out clears the selection");
		}, context);
	});

	it("can be turned off before sign-in and on and off afterwards without losing access", async () => {
		await w.managing((account, ctx) => account.setModels({ on: false }, ctx));
		const access = await w.signIn();
		await w.managing(async (account, ctx) => {
			assert.equal(account.models.value, false);
			await account.setModels({ on: false }, ctx);
			assert.deepEqual(await providers(), [], "none with models off");
			await account.setModels({ on: true }, ctx);
			await waitForLink();
			await account.setModels({ on: false }, ctx);
			assert.deepEqual(await providers(), [], "turning models off removes the linked provider");
			assert.equal(account.tools.value, true, "the MCP switch is independent");
			assert.equal(await access.token(ctx), BEARER);
			await account.setModels({ on: true }, ctx);
			await waitForLink();
		});
	});

	it("turns models off after a hand deletion, not the sign-in; turning them back on restores the id", async () => {
		const access = await w.signIn();
		await waitForLink();
		await w.ownerAtPi((pi, ctx) => withTicks(pi, "move")!.removeThing({ thing: linked }, ctx));
		await w.managing((account, ctx) =>
			until(account.models, (on) => !on, within("models off after a deletion", ctx)),
		);
		assert.equal(await access.token(context), BEARER, "deleting a linked provider preserves access");
		assert.deepEqual(await providers(), []);
		await w.managing((account, ctx) => account.setModels({ on: true }, ctx));
		await waitForLink();
	});

	it("stays held across sign-out without models or auth, then follows the next sign-in", async () => {
		await w.signIn();
		await waitForLink();
		await w.t.host.root(async (ctx) => {
			const ref = await ctx.get(RadiusLogin.contract, { workspace: w.pi, thing: linked });
			assert.equal((await ref.authorize!({}, ctx)).auth.apiKey, BEARER);
			await w.managing((account, ctx) => account.signOut({}, ctx));
			await accessUntil(w.t, (value) => value === undefined, "the access gone");
			const out = await until(
				ref.info,
				(now) => now.status === "signInAgain",
				within("the linked provider signed out", ctx),
			);
			assert.deepEqual(out.models, [], "no models while signed out");
			await assert.rejects(ref.authorize!({}, ctx), "no authorization while signed out");
			await w.signIn();
			await until(ref.info, (now) => now.status === "signedIn", within("the linked provider signed in again", ctx));
			assert.equal((await ref.authorize!({}, ctx)).auth.apiKey, BEARER);
			await waitForLink();
		}, context);
	});

	it("cannot be made by hand or signed in separately, even by the owner", async () => {
		await w.signIn();
		await waitForLink();
		await refused(
			w.ownerAtPi((pi, ctx) =>
				withTicks(pi, "make")!.makeThing(
					{
						kind: RadiusLogin.name,
						name: "Another",
						input: { source: "radius" },
					},
					ctx,
				),
			),
			"forbidden",
			"linkedRadius",
		);
		const attempt = await standaloneAttempt();
		await w.t.host.root(
			async (ctx) => {
				const ref = await ctx.get(RadiusLogin.contract, { workspace: w.pi, thing: linked });
				await refused(withTicks(ref, "manage")!.signInAgain({ attempt }, ctx), "invalid", "linkedRadius");
				assert.equal(ref.source.value.kind, "radius");
			},
			context,
			{ principal: w.owner },
		);
	});

	it("leaves a standalone provider of the same kind and name alone", async () => {
		await w.signIn();
		await waitForLink();
		const attempt = await standaloneAttempt();
		const made = await w.ownerAtPi((pi, ctx) =>
			withTicks(pi, "make")!.makeThing(
				{
					kind: RadiusLogin.name,
					name: "Radius models",
					input: { attempt },
				},
				ctx,
			),
		);
		await w.managing((account, ctx) => account.setModels({ on: false }, ctx));
		await w.managing((account, ctx) => account.signOut({}, ctx));
		assert.deepEqual(await providers(), [{ thing: made.thing, name: "Radius models" }]);
		await w.t.host.root(async (ctx) => {
			const ref = await ctx.get(RadiusLogin.contract, { workspace: w.pi, thing: made.thing });
			assert.equal(ref.source.value.kind, "stored");
			assert.equal((await ref.authorize!({}, ctx)).auth.apiKey, "standalone");
		}, context);
	});
});

describe("the models switch", () => {
	it("lets an Admin see it, but only the owner change it", async () => {
		const admin = await person(w.t, { name: "Ada", in: [w.pi], role: "admin" }, context);
		assert.equal(await w.managing(async (account) => account.models.value, admin), true);
		await assert.rejects(
			w.managing((account, ctx) => account.setModels({ on: false }, ctx), admin),
			(error: { code?: string; details?: { message?: { key?: string } } }) =>
				error.code === "forbidden" && error.details?.message?.key === "ownerOnlyModels",
			"the models switch is an owner's",
		);
	});
});
