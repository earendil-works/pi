// Radius's models in Pi (`RadiusModels`) and the switch that keeps them: made at sign-in by default, a stable id even
// after deletion by hand, a sign-in that belongs to Global Radius (never the provider's own, nor a Radius login's), a
// deletion refused in an archived place leaving the switch on (the switch's store-only write, `writeSwitch`, answering
// before that pass and its refusal, `setOn` with it), authorizing refused while a lock on the account is held closed,
// no models and no load with a gateway this Pi can't use,
// and a store whose version 1 kept a `pi.providers.radius` provider over the sign-in (made, or its make interrupted).

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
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
	type PiRoamPrincipal,
	Server,
	sourceKey,
	sqliteBackend,
	type ThingId,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import { builtInKindOf } from "@earendil-works/pi-roam/v1/providers";
import { callerKey, makeThing, openNodeSqliteDatabase, Things, thingIdFor } from "@earendil-works/pi-roam/v1/server";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { ModelDefinitions } from "@earendil-works/pi-roam/v1/server/providers";
import {
	ids,
	owner as ownerOf,
	person,
	refused,
	TEST_PLACES,
	type TestServer,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { signInRadius, vaultSeeded } from "../../../test/radius-stand-in.ts";
import { onlyBuiltIns } from "../../../test/support.ts";
import { heldClosedOn, lockedOn } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { RadiusAccount, RadiusModels } from "../contract.ts";
import { RadiusCredential } from "../credential.ts";
import { FIRST_KEPT, Kept } from "../kept-thing.ts";
import { RADIUS_PROVIDER } from "../own.ts";
import { radiusPlugin } from "../plugin.ts";
import { MODELS_KEY, ProviderSync } from "../provider-sync.ts";
import { RadiusModelsOffered } from "../radius-models.ts";
import { BEARER, startRadius } from "./radius.ts";
import { accessUntil, RADIUS_BUILT_INS, type RadiusWorld, radiusWorld } from "./radius-world.ts";

/** pi-ai's Radius model provider kind (the providers plugin's): a Radius login, with a sign-in of its own. */
const RadiusLogin = builtInKindOf(RADIUS_PROVIDER)!;

// Each case gets its own Pi: the sign-in and the models it keeps are shared by the whole server.
const leaveOut = onlyBuiltIns(...RADIUS_BUILT_INS);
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

/** An API-key sign-in ready to use on a Radius login. */
function loginAttempt(host: Host<PiRoamPrincipal>, owner: Extract<PiRoamPrincipal, { kind: "person" }>) {
	return host.root(async (ctx) => {
		const signIns = await ctx.get(CredentialSignIns, { person: owner.person });
		return signIns.hold({ flow: flowOf(RadiusLogin), credential: { type: "api_key", key: "own-key" } }, ctx);
	}, context);
}

describe("Radius's models in Pi", () => {
	beforeEach(async () => {
		w = await radiusWorld({ leaveOut });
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
			const models = await ref.models.watch(ctx);
			await until(
				ref.models,
				(now) => now.rows.some(({ model }) => model === "radius-chat"),
				within("the gateway's models offered", ctx),
			);
			const definitions = (await w.t.host.registry(ModelDefinitions, ctx)).value.get(RadiusModels.name)!.value;
			assert.equal(
				((await definitions.definition(thing, ids.model("radius-chat"), ctx)) as { id: string }).id,
				"radius-chat",
			);
			assert.equal((await ref.authorize!({}, ctx)).auth.apiKey, BEARER);
			await w.managing((account, ctx) => account.signOut({}, ctx));
			assert.equal(credential.current.value, null, "sign-out clears the selection");
			await until(ref.models, (now) => now.rows.length === 0, within("no models signed out", ctx));
			await models.stop();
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
			const models = await ref.models.watch(ctx);
			await w.managing((account, ctx) => account.signOut({}, ctx));
			await accessUntil(w.t, (value) => value === undefined, "the access gone");
			await until(ref.info, (now) => now.status === "signInAgain", within("signed out", ctx));
			await until(ref.models, (now) => now.rows.length === 0, within("no models while signed out", ctx));
			await models.stop();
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
		const attempt = await loginAttempt(w.t.host, w.owner);
		await w.t.host.root(
			async (ctx) => {
				const ref = await ctx.get(RadiusModels.contract, { workspace: w.pi, thing });
				await refused(withTicks(ref, "manage")!.signInAgain({ attempt }, ctx), "invalid", "modelsSignIn");
			},
			context,
			{ principal: w.owner },
		);
	});

	it("leave a Radius login alone", async () => {
		await w.signIn();
		await waitForModels();
		const attempt = await loginAttempt(w.t.host, w.owner);
		const made = await w.ownerAtPi((pi, ctx) =>
			withTicks(pi, "make")!.makeThing({ kind: RadiusLogin.name, name: "Radius", input: { attempt } }, ctx),
		);
		await w.managing((account, ctx) => account.setModels({ on: false }, ctx));
		await w.managing((account, ctx) => account.signOut({}, ctx));
		assert.deepEqual(await providers(RadiusLogin.name), [{ thing: made.thing, name: "Radius" }]);
		await w.t.host.root(async (ctx) => {
			const ref = await ctx.get(RadiusLogin.contract, { workspace: w.pi, thing: made.thing });
			assert.equal(ref.source.value.kind, "stored");
			assert.equal((await ref.authorize!({}, ctx)).auth.apiKey, "own-key");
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

	it("answer a store-only switch write (writeSwitch) before its pass: a refused deletion fails setOn, not it", async () => {
		await w.signIn();
		await waitForModels();
		const store = await thingsStore(w.t.host, context);
		const workspace = await w.workspace(ids.session("s"));
		await store.move({ workspace, from: w.pi, thing }, context);
		await store.setArchived({ parent: w.pi, workspace, archived: true }, context);
		const sync = await w.t.host.get(ProviderSync, {}, context);
		await assert.rejects(sync.setOn({ on: false }, context), "setOn answers with its pass's refusal");
		assert.equal(await sync.writeSwitch({ on: false }, context), null, "answered once written");
		// Its pass, refused the same way, leaves the switch on.
		await until(sync.on, (on) => on, within("the switch on", context));
		assert.ok(
			(await store.placesIn(workspace, context)).some((row) => row.thing === thing),
			"still there",
		);
	});
});

describe("Radius's models under device policy", () => {
	let admin: string;
	beforeEach(async () => {
		admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-radius-admin-")));
		w = await radiusWorld({ leaveOut, admin: { folder: admin } });
		thing = thingIdFor(w.pi, RadiusModels, MODELS_KEY);
	});
	afterEach(async () => {
		await w?.close();
		await rm(admin, { recursive: true, force: true });
	});

	it("refuse to authorize while a lock on the account is held closed, and authorize once it is in force", async () => {
		await w.signIn();
		await waitForModels();
		const lock = (value: object) =>
			writeFile(join(admin, "pi.json"), JSON.stringify({ kinds: { [RadiusAccount.name]: { value, lock: true } } }), {
				mode: 0o600,
			});
		await lock({ models: "yes" });
		await heldClosedOn(w.t.host, RadiusAccount.name, "held closed");
		await w.t.host.root(async (ctx) => {
			const ref = await ctx.get(RadiusModels.contract, { workspace: w.pi, thing });
			const why = await ref.authorize!({}, ctx).then(
				() => "authorized",
				(error: unknown) => (error as { details?: { message?: { key?: string } } }).details?.message?.key,
			);
			assert.equal(why, "accountPolicyApplying");
			await lock({ models: true });
			await lockedOn(w.t.host, RadiusAccount.name, "in force");
			assert.equal((await ref.authorize!({}, ctx)).auth.apiKey, BEARER);
		}, context);
	});

	it("locked on, are made once a restriction that refused their make lifts, with no other change", async (t) => {
		const reported = t.mock.method(console, "error", () => {});
		const restrict = (kinds: object) => writeFile(join(admin, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });
		const lock = { [RadiusAccount.name]: { value: { models: true }, lock: true } };
		await restrict({ ...lock, [RadiusModels.name]: { make: "none" } });
		await lockedOn(w.t.host, RadiusAccount.name, "the models switch locked on");
		await w.signIn();
		// The sign-in's pass is refused by the restriction: none made.
		await eventually(
			async () =>
				reported.mock.calls.some(({ arguments: [line] }) => String(line).includes("model provider was not made")),
			(refused) => refused,
		);
		assert.deepEqual(await providers(), [], "none made while restricted");
		await restrict(lock);
		await waitForModels();
	});
});

describe("Radius's models with a gateway this Pi can't use", () => {
	let next: TestServer | undefined;

	beforeEach(async () => {
		w = await radiusWorld({ leaveOut });
		thing = thingIdFor(w.pi, RadiusModels, MODELS_KEY);
	});

	afterEach(async () => {
		await next?.close(context);
		next = undefined;
		await w?.close();
	});

	it("say Global → Radius needs a sign-in and list no models, never loading pi-ai's provider", async (t) => {
		await w.signIn();
		await waitForModels();
		process.env.PI_ROAM_RADIUS_GATEWAY = "not-a-url";
		// A read of pi-ai's provider here fails (the gateway): it would be reported on stderr.
		const reported = t.mock.method(console, "error");
		next = await w.t.restart(context);
		const offered = next.host.hold(RadiusModelsOffered, {}, context);
		const state = await until(
			offered.state,
			(now) => now.kind === "live" || (now.kind === "failed" && now.cause.kind !== "waiting"),
			within("the models' object after the restart", context),
		);
		assert.equal(state.kind, "live", "the models' object goes live");
		assert.equal(await offered.definition({ model: ids.model("radius-chat") }, context), null);
		await next.host.root(async (ctx) => {
			const ref = await ctx.get(RadiusModels.contract, { workspace: w.pi, thing });
			assert.equal(ref.info.value.status, "signInAgain");
			const models = await ref.models.watch(ctx);
			assert.deepEqual(models.value.rows, []);
			assert.deepEqual(ref.info.value.catalog, { kind: "listed" });
			await models.stop();
		}, context);
		assert.ok(
			!reported.mock.calls.some(({ arguments: [line] }) => String(line).includes("Radius's models were not read")),
			"nothing read while signed out",
		);
	});
});

describe("the models switch", () => {
	beforeEach(async () => {
		w = await radiusWorld({ leaveOut });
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

describe("a store whose version 1 kept a provider over the sign-in", () => {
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

	/**
	 * A Pi from before, its version 1 thing a `pi.providers.radius` made in Pi (by the plugin's key with `keyed`, as
	 * version 1 made it, else a person's: any one of the kind stands in), its switch's document at `place` of it; then
	 * the server on today's code on its data, with the stand-in Radius, for `check`.
	 */
	async function upgraded(
		keyed: boolean,
		place: (old: ThingId) => Kept["place"],
		check: (t: TestServer, old: ThingId, made: ThingId) => Promise<void>,
	) {
		const radius = await startRadius();
		process.env.PI_ROAM_RADIUS_GATEWAY = radius.gateway;
		try {
			const first = await testServer({ plugins: [TEST_PLACES], leaveOut: [...leaveOut, "radius"] }, context);
			let old: ThingId;
			try {
				const owner = await ownerOf(first, context);
				await vaultSeeded(first.host, context);
				const attempt = await loginAttempt(first.host, owner);
				const pi = await first.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
				const make = { name: "Radius", input: { attempt } };
				old = await first.host.root(
					async (ctx) =>
						keyed
							? (
									await makeThing(
										await ctx.get(Things, {}),
										RadiusLogin,
										{
											...make,
											workspace: pi,
											by: { kind: "person", person: owner.person },
											key: radiusPlugin.id("models"),
										},
										ctx,
									)
								).thing
							: (
									await withTicks(await ctx.get(Workspace, { workspace: pi }), "make")!.makeThing(
										{ kind: RadiusLogin.name, ...make },
										ctx,
									)
								).thing,
					context,
					{ principal: owner },
				);
				if (keyed) assert.equal(old, thingIdFor(pi, RadiusLogin, radiusPlugin.id("models")), "version 1's id");
				await first.stop(context);
			} catch (error) {
				await first.close(context);
				throw error;
			}
			await onStore(join(first.dataDir, "server", "store.sqlite"), oldFacet, async (host) => {
				await (await host.get(OldSync, {}, context)).put({ on: true, place: place(old) }, context);
			});
			const t = await testServer({ plugins: [TEST_PLACES], leaveOut, dataDir: first.dataDir }, context);
			try {
				const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
				await check(t, old, thingIdFor(pi, RadiusModels, MODELS_KEY));
				assert.deepEqual(t.errors, []);
			} finally {
				await t.close(context);
			}
		} finally {
			await radius.close();
			delete process.env.PI_ROAM_RADIUS_GATEWAY;
		}
	}

	/** Waits until `t`'s Pi holds `made` and not `old`, signed in; the switch stays on. */
	async function replaced(t: TestServer, old: ThingId, made: ThingId) {
		const store = await thingsStore(t.host, context);
		await eventually(
			async () => store.thing(old, context),
			(row) => row === undefined,
		);
		await signInRadius(t.host, context);
		await eventually(
			async () => store.thing(made, context),
			(row) => row !== undefined,
		);
		const sync = await t.host.get(ProviderSync, {}, context);
		assert.equal(sync.on.value, true, "the switch stays");
	}

	it("deletes the provider version 1 made and makes Radius's models in its place", async () => {
		await upgraded(false, (old) => ({ kind: "made", thing: old }), replaced);
	});

	it("deletes the thing of a version 1 make a stop interrupted before it was recorded made", async () => {
		await upgraded(true, () => ({ kind: "making" }), replaced);
	});
});

/** A host on the store file at `path` with `facet` loaded as the Radius plugin, for `work`; closed after it. */
async function onStore(
	path: string,
	facet: Facet<PiRoamPrincipal>,
	work: (host: Host<PiRoamPrincipal>) => Promise<void>,
) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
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
