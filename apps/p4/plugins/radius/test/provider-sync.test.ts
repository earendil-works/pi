// Radius's models in Pi (`RadiusModels`) and the switch that keeps them: made at sign-in by default, a stable id even
// after deletion by hand, a sign-in that belongs to Global Radius (never the provider's own, nor a standalone Radius
// model provider's), a deletion refused in an archived place leaving the switch on, and a store whose version 1 kept a
// `pi.providers.radius` provider linked to the sign-in.

import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	type IdOf,
	method,
	openStore,
	type P4Principal,
	Server,
	sourceKey,
	sqliteBackend,
	type ThingId,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { builtInKindOf } from "@earendil-works/p4/v1/providers";
import { callerKey, openNodeSqliteDatabase, Things, thingIdFor } from "@earendil-works/p4/v1/server";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import { ModelDefinitions } from "@earendil-works/p4/v1/server/providers";
import {
	ids,
	owner as ownerOf,
	person,
	refused,
	TEST_PLACES,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/p4/v1/testing";
import { fauxProvider } from "@earendil-works/p4/v1/worker";
import { signInRadius, vaultSeeded } from "../../../test/radius-stand-in.ts";
import { eventually } from "../../../test/until.ts";
import { RadiusModels } from "../contract.ts";
import { RadiusCredential } from "../credential.ts";
import { FIRST_KEPT, Kept } from "../kept-thing.ts";
import { RADIUS_PROVIDER } from "../own.ts";
import { radiusPlugin } from "../plugin.ts";
import { MODELS_KEY, ProviderSync } from "../provider-sync.ts";
import { BEARER, startRadius } from "./radius.ts";
import { accessUntil, type RadiusWorld, radiusWorld } from "./radius-world.ts";

// pi-ai ships Radius's models for Radius's own gateway only: at the stand-in's, its Radius provider lists these.
(globalThis as { radiusTestModels?: unknown }).radiusTestModels = fauxProvider({
	provider: "radius",
	models: [{ id: "radius-chat" }],
}).provider.getModels();
registerHooks({
	resolve(specifier, hookContext, next) {
		if (specifier !== "@earendil-works/pi-ai/providers/radius" || hookContext.parentURL?.startsWith("data:"))
			return next(specifier, hookContext);
		const real = JSON.stringify(next(specifier, hookContext).url);
		const source = `import { radiusProvider as real } from ${real};
export function radiusProvider(options) {
	const provider = real(options);
	return { ...provider, getModels: () => globalThis.radiusTestModels };
}`;
		return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
	},
});

/** pi-ai's Radius provider's own model provider kind (the providers plugin's: a standalone sign-in). */
const Standalone = builtInKindOf(RADIUS_PROVIDER)!;

let w: RadiusWorld;
let thing: IdOf<typeof RadiusModels>;

/** The model providers of kind `kind` in Global, with names as a picker shows them. */
async function providers(kind = RadiusModels.name) {
	const store = await thingsStore(w.t.host, context);
	const here = await store.placesIn(w.pi, context);
	return here.filter((place) => place.kind === kind).map(({ thing, name }) => ({ thing, name }));
}

/** Radius's models as soon as the sign-in's pass made them. */
async function waitForModels() {
	const found = await eventually(providers, (rows) => rows.some((row) => row.thing === thing));
	assert.deepEqual(found, [{ thing, name: "Radius" }], "one Radius models provider");
}

/** An independent API-key sign-in ready to use on a standalone Radius model provider. */
function standaloneAttempt(host: Host<P4Principal>, owner: Extract<P4Principal, { kind: "person" }>) {
	return host.root(async (ctx) => {
		const signIns = await ctx.get(CredentialSignIns, { person: owner.person });
		return signIns.hold({ flow: flowOf(Standalone), credential: { type: "api_key", key: "standalone" } }, ctx);
	}, context);
}

describe("Radius's models in Pi", () => {
	beforeEach(async () => {
		w = await radiusWorld();
		thing = thingIdFor(w.pi, RadiusModels, MODELS_KEY);
	});

	afterEach(async () => {
		const errors = [...(w?.t.errors ?? [])];
		await w?.close();
		assert.deepEqual(errors, []);
	});

	it("are made at sign-in by default and use the Pi's sign-in", async () => {
		assert.equal(await w.managing(async (account) => account.models.value), true, "models default on");
		assert.deepEqual(await providers(), [], "none before sign-in");
		await w.signIn();
		await waitForModels();
		const store = await thingsStore(w.t.host, context);
		const made = await store.thing(thing, context);
		assert.equal(sourceKey(made!.madeBy), sourceKey({ kind: "plugin", plugin: radiusPlugin.name }));
		await w.t.host.root(async (ctx) => {
			const credential = await ctx.get(RadiusCredential, {});
			assert.equal(credential.current.value?.status, "signedIn", "Global Radius owns the credential");
			const ref = await ctx.get(RadiusModels.contract, { workspace: w.pi, thing });
			assert.equal(ref.info.value.providerType, RADIUS_PROVIDER);
			assert.equal(ref.info.value.status, "signedIn");
			assert.equal(ref.info.value.method, "oauth");
			assert.deepEqual(
				ref.info.value.models.map(({ model }) => model),
				["radius-chat"],
				"Radius's models offered",
			);
			const definitions = (await w.t.host.registry(ModelDefinitions, ctx)).value.get(RadiusModels.name)!.value;
			assert.equal(
				((await definitions.definition(thing, ids.model("radius-chat"), ctx)) as { id: string }).id,
				"radius-chat",
			);
			assert.equal((await ref.authorize!({}, ctx)).auth.apiKey, BEARER);
			await w.managing((account, ctx) => account.signOut({}, ctx));
			assert.equal(credential.current.value, null, "sign-out clears the selection");
			await until(ref.info, (now) => now.models.length === 0, within("no models signed out", ctx));
			assert.equal(await definitions.definition(thing, ids.model("radius-chat"), ctx), undefined, "none defined");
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
			await waitForModels();
			await account.setModels({ on: false }, ctx);
			assert.deepEqual(await providers(), [], "turning models off removes them");
			assert.equal(account.tools.value, true, "the MCP switch is independent");
			assert.equal(await access.token(ctx), BEARER);
			await account.setModels({ on: true }, ctx);
			await waitForModels();
		});
	});

	it("turn the switch off when deleted by hand, not the sign-in; turning it back on restores the id", async () => {
		const access = await w.signIn();
		await waitForModels();
		await w.ownerAtPi((pi, ctx) => withTicks(pi, "move")!.removeThing({ thing }, ctx));
		await w.managing((account, ctx) =>
			until(account.models, (on) => !on, within("models off after a deletion", ctx)),
		);
		assert.equal(await access.token(context), BEARER, "deleting them preserves access");
		assert.deepEqual(await providers(), []);
		await w.managing((account, ctx) => account.setModels({ on: true }, ctx));
		await waitForModels();
	});

	it("stay across sign-out without models or auth, then follow the next sign-in", async () => {
		await w.signIn();
		await waitForModels();
		await w.t.host.root(async (ctx) => {
			const ref = await ctx.get(RadiusModels.contract, { workspace: w.pi, thing });
			assert.equal((await ref.authorize!({}, ctx)).auth.apiKey, BEARER);
			await w.managing((account, ctx) => account.signOut({}, ctx));
			await accessUntil(w.t, (value) => value === undefined, "the access gone");
			const out = await until(ref.info, (now) => now.status === "signInAgain", within("signed out", ctx));
			assert.deepEqual(out.models, [], "no models while signed out");
			await assert.rejects(ref.authorize!({}, ctx), "no authorization while signed out");
			await w.signIn();
			await until(ref.info, (now) => now.status === "signedIn", within("signed in again", ctx));
			assert.equal((await ref.authorize!({}, ctx)).auth.apiKey, BEARER);
			await waitForModels();
		}, context);
	});

	it("cannot be made by hand or signed in separately, even by the owner", async () => {
		await w.signIn();
		await waitForModels();
		await refused(
			w.ownerAtPi((pi, ctx) =>
				withTicks(pi, "make")!.makeThing({ kind: RadiusModels.name, name: "Another", input: {} }, ctx),
			),
			"forbidden",
		);
		const attempt = await standaloneAttempt(w.t.host, w.owner);
		await w.t.host.root(
			async (ctx) => {
				const ref = await ctx.get(RadiusModels.contract, { workspace: w.pi, thing });
				await refused(withTicks(ref, "manage")!.signInAgain({ attempt }, ctx), "invalid", "modelsSignIn");
			},
			context,
			{ principal: w.owner },
		);
	});

	it("leave a standalone Radius model provider alone", async () => {
		await w.signIn();
		await waitForModels();
		const attempt = await standaloneAttempt(w.t.host, w.owner);
		const made = await w.ownerAtPi((pi, ctx) =>
			withTicks(pi, "make")!.makeThing({ kind: Standalone.name, name: "Radius", input: { attempt } }, ctx),
		);
		await w.managing((account, ctx) => account.setModels({ on: false }, ctx));
		await w.managing((account, ctx) => account.signOut({}, ctx));
		assert.deepEqual(await providers(Standalone.name), [{ thing: made.thing, name: "Radius" }]);
		await w.t.host.root(async (ctx) => {
			const ref = await ctx.get(Standalone.contract, { workspace: w.pi, thing: made.thing });
			assert.equal(ref.source.value.kind, "stored");
			assert.equal((await ref.authorize!({}, ctx)).auth.apiKey, "standalone");
		}, context);
	});

	// ERNDL-1801: a deletion refused in an archived place used to leave the switch off with the provider in place.
	it("keep the switch on when their deletion is refused in an archived place, and go once it is restored", async () => {
		await w.signIn();
		await waitForModels();
		const store = await thingsStore(w.t.host, context);
		const workspace = await w.workspace(ids.session("s"));
		await store.move({ workspace, from: w.pi, thing }, context);
		await store.setArchived({ parent: w.pi, workspace, archived: true }, context);
		const off = () => w.managing((account, ctx) => account.setModels({ on: false }, ctx));
		await assert.rejects(off(), "refused while their place is archived");
		assert.equal(await w.managing(async (account) => account.models.value), true, "the switch stays on");
		await store.setArchived({ parent: w.pi, workspace, archived: false }, context);
		assert.ok(
			(await store.placesIn(workspace, context)).some((row) => row.thing === thing),
			"still there",
		);
		await off();
		assert.equal(await w.managing(async (account) => account.models.value), false);
		assert.equal(
			(await store.placesIn(workspace, context)).some((row) => row.thing === thing),
			false,
		);
	});
});

describe("the models switch", () => {
	beforeEach(async () => {
		w = await radiusWorld();
	});

	afterEach(async () => {
		const errors = [...(w?.t.errors ?? [])];
		await w?.close();
		assert.deepEqual(errors, []);
	});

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

describe("a store whose version 1 kept a linked provider", () => {
	/** Version 1's switch document: the same schema, its place a `pi.providers.radius` model provider. */
	const LinkedV1 = radiusPlugin.document("linked-provider", {
		schema: Kept,
		version: 1,
		initial: FIRST_KEPT,
		persist: true,
		checkpointWhen: () => true,
	});

	/** An object of the switch's own name, writing version 1's document. */
	const OldSync = radiusPlugin.local("provider-sync", {
		version: 3,
		params: {},
		members: { put: method(Kept) },
	});

	const oldFacet = defineFacet((host) => {
		host.serve(OldSync, (_params, self) => {
			const kept = self.document(LinkedV1);
			return {
				put: async (value, ctx) => {
					await kept.change((draft) => {
						draft.on = value.on;
						draft.place = value.place;
					}, ctx);
					return null;
				},
			};
		});
	});

	it("deletes the linked provider version 1 made and makes Radius's models in its place", async () => {
		const radius = await startRadius();
		process.env.P4_RADIUS_GATEWAY = radius.gateway;
		try {
			// A Pi from before: its linked provider a `pi.providers.radius` thing (any one of the kind stands in).
			const first = await testServer({ plugins: [TEST_PLACES], leaveOut: ["radius"] }, context);
			let linked: ThingId;
			try {
				const owner = await ownerOf(first, context);
				await vaultSeeded(first.host, context);
				const attempt = await standaloneAttempt(first.host, owner);
				const pi = await first.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
				linked = (
					await first.host.root(
						async (ctx) =>
							withTicks(await ctx.get(Workspace, { workspace: pi }), "make")!.makeThing(
								{ kind: Standalone.name, name: "Radius", input: { attempt } },
								ctx,
							),
						context,
						{ principal: owner },
					)
				).thing;
				await first.stop(context);
			} catch (error) {
				await first.close(context);
				throw error;
			}
			await onStore(join(first.dataDir, "server", "store.sqlite"), oldFacet, async (host) => {
				await (await host.get(OldSync, {}, context)).put(
					{ on: true, place: { kind: "made", thing: linked } },
					context,
				);
			});
			const t = await testServer({ plugins: [TEST_PLACES], dataDir: first.dataDir }, context);
			try {
				const store = await thingsStore(t.host, context);
				await eventually(
					async () => store.thing(linked, context),
					(row) => row === undefined,
				);
				await signInRadius(t.host, context);
				const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
				const made = thingIdFor(pi, RadiusModels, MODELS_KEY);
				await eventually(
					async () => store.thing(made, context),
					(row) => row !== undefined,
				);
				const sync = await t.host.get(ProviderSync, {}, context);
				assert.equal(sync.on.value, true, "the switch stays");
				assert.deepEqual(t.errors, []);
			} finally {
				await t.close(context);
			}
		} finally {
			await radius.close();
			delete process.env.P4_RADIUS_GATEWAY;
		}
	});
});

/** A host on the store file at `path` with `facet` loaded as the Radius plugin, for `work`; closed after it. */
async function onStore(path: string, facet: Facet<P4Principal>, work: (host: Host<P4Principal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<P4Principal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: radiusPlugin.name, facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
