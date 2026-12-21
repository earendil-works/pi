// The Radius sign-in's carry-over of a restore (`restore-carry-over.ts`), on Pi Roam's real servers against the
// stand-in Radius's sign-in side: a signed-in Pi exports its sign-in with its credential, a signed-out one nothing;
// applied on another Pi (the restored one), it signs that Pi's Radius thing in as the same person, with the carried
// credential's access token and its vault holding one credential, also when applied again or over a sign-in the
// restored Pi had (of another person, or of the same one with a grant revoked since) and never over a sign-out or
// another sign-in made after it; a sign-in of another gateway is reported and dropped, the restore going on; a carried
// access token that expired is refreshed, and a refresh naming another organization than the carried pin leaves the Pi
// asking for a sign-in again; a record this plugin did not export fails its schema (the backup plugin drops it). A Pi
// whose sign-in document is still version 1's (no record adopted yet) stays signed in as it was, and adopts a carried
// record.
//
// The two cases that sign nothing in share one server: they only read a signed-out Pi's carry-over. Every other case
// signs a Pi's one Radius thing in (and changes the stand-in's grants), so it starts its own Radius and Pis.

import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, afterEach, before, beforeEach, describe, it, mock } from "node:test";
import {
	type Ctx,
	checkValue,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Host,
	lit,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	type Static,
	sqliteBackend,
	str,
	type ThingId,
	union,
	until,
	type WithTicks,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { callerKey, OneThing, openNodeSqliteDatabase, ThingRecords, Things } from "@earendil-works/pi-roam/v1/server";
import { type RestoreCarryOver, RestoreCarryOvers } from "@earendil-works/pi-roam/v1/server/backup";
import { ids, owner as machineOwner, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import {
	ORGANIZATION,
	ORGANIZATION_NAME,
	PRINCIPAL,
	type StandInRadius,
	signInRadius,
	startOAuthRadius,
	USER,
	vaultSeeded,
} from "../../../test/radius-stand-in.ts";
import { onlyBuiltIns } from "../../../test/support.ts";
import type { CarriedSignIn } from "../account-sign-in.ts";
import { RadiusAccess, type RadiusAccessValue } from "../contract.server.ts";
import { type AccountState, RadiusAccount } from "../contract.ts";
import { RadiusCredential } from "../credential.ts";
import { radiusPlugin } from "../plugin.ts";
import { RADIUS_BUILT_INS } from "./radius-world.ts";

/** Both Pis run Radius and its dependencies, including the backup plugin's real carry-over registry. */
const leaveOut = onlyBuiltIns(...RADIUS_BUILT_INS);

/** The secrets plugin's records' owner on the things store: its name. */
const SECRETS_OWNER = ids.plugin("pi.secrets");

let radius: StandInRadius;
/** The new Pi, whose first start signed in, and the restored one. */
let fresh: TestServer;
let restored: TestServer;

/** The Radius thing as a Manage holder holds it. */
type Managed = WithTicks<typeof RadiusAccount.contract, ["manage"]>;

/** Runs `fn` with the Radius thing on `t` held by its owner with Manage. */
async function asOwner<T>(t: TestServer, fn: (account: Managed, ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	const owner = await machineOwner(t, context);
	return t.host.root(
		async (ctx) => {
			const pi = await (await ctx.get(Things, {})).pi({}, ctx);
			const thing = await radiusThing(ctx);
			const account = withTicks(await ctx.get(RadiusAccount.contract, { workspace: pi, thing }), "manage");
			if (account === undefined) throw new Error("test: no Manage on the Radius thing");
			return fn(account, ctx);
		},
		context,
		{ principal: owner },
	);
}

/** The Radius thing's id, once seeded. */
async function radiusThing(ctx: Ctx<PiRoamPrincipal>): Promise<ThingId> {
	const one = await ctx.get(OneThing, { kind: RadiusAccount.name });
	return until(one.thing, (thing) => thing !== "", within("the Radius thing", ctx));
}

/** Signs `t` in by the commands' sign-in, approved at once; once signed in. */
async function signIn(t: TestServer): Promise<void> {
	await signInRadius(t.host, context);
	await accountUntil(t, (account) => account.status === "signedIn", "signed in");
}

/** `t`'s Radius account once it passes `done`. */
function accountUntil(t: TestServer, done: (account: AccountState) => boolean, what: string) {
	return asOwner(t, (account, ctx) => until(account.account, done, within(what, ctx)));
}

/** `t`'s Radius access once there is one. */
async function accessOf(t: TestServer): Promise<RadiusAccessValue> {
	const access = await t.host.registry(RadiusAccess, context);
	return (await until(access, (value) => value !== undefined, within("the access", context)))!;
}

/** The Radius plugin's carry-over on `t`. */
async function carryOver(t: TestServer): Promise<RestoreCarryOver> {
	const entry = (await t.host.registry(RestoreCarryOvers, context)).value.get("pi.radius.sign-in");
	if (entry === undefined) throw new Error("test: no Radius carry-over");
	return entry.value;
}

/** What `t` exports. */
const exported = async (t: TestServer) => t.host.root(async (ctx) => (await carryOver(t)).exported(ctx), context);

/** Applies `record` on `t`, once its vault is seeded (as the `vault` stage's carry-over comes first on a restored Pi). */
async function apply(t: TestServer, record: unknown): Promise<void> {
	await vaultSeeded(t.host, context);
	await t.host.root(async (ctx) => (await carryOver(t)).apply(record, ctx), context);
}

/** How many credentials `t`'s vault keeps for its Radius thing. */
async function credentials(t: TestServer): Promise<number> {
	return t.host.root(async (ctx) => {
		const thing = await radiusThing(ctx);
		const page = await (await ctx.get(ThingRecords, {})).records.ofThing.page(
			{ owner: SECRETS_OWNER, thing },
			10,
			ctx,
		);
		return page.items.length;
	}, context);
}

describe("the Radius sign-in's carry-over on a Pi never signed in", () => {
	/** The one Pi of these cases, which none signs in. */
	let t: TestServer;

	before(async () => {
		radius = await startOAuthRadius();
		process.env.PI_ROAM_RADIUS_GATEWAY = radius.gateway;
		t = await testServer({ leaveOut }, context);
	});

	after(async () => {
		const errors = [...(t?.errors ?? [])];
		await t?.close(context);
		await radius?.close();
		delete process.env.PI_ROAM_RADIUS_GATEWAY;
		assert.deepEqual(errors, []);
	});

	afterEach(() => {
		assert.deepEqual(t.errors, [], "the case's own errors");
	});

	it("is nothing while signed out", async () => {
		assert.equal(await exported(t), null);
	});

	it("refuses a record it did not export: its schema, which the backup plugin checks before any apply", async () => {
		const { schema } = await carryOver(t);
		assert.notEqual(checkValue(schema, { gateway: "" }), undefined);
	});
});

describe("the Radius sign-in carried over a restore", () => {
	beforeEach(async () => {
		radius = await startOAuthRadius();
		process.env.PI_ROAM_RADIUS_GATEWAY = radius.gateway;
		fresh = await testServer({ leaveOut }, context);
		restored = await testServer({ leaveOut }, context);
	});

	afterEach(async () => {
		const errors = [...(fresh?.errors ?? []), ...(restored?.errors ?? [])];
		await fresh?.close(context);
		await restored?.close(context);
		await radius?.close();
		delete process.env.PI_ROAM_RADIUS_GATEWAY;
		assert.deepEqual(errors, []);
	});

	it("signs the restored Pi in as the same person, with the carried credential, once also when applied again", async () => {
		await signIn(fresh);
		const record = await exported(fresh);
		assert.notEqual(record, null, "a signed-in Pi carries its sign-in");
		await apply(restored, record!);
		const account = await accountUntil(restored, (a) => a.status === "signedIn", "the restored Pi signed in");
		assert.deepEqual(account, {
			status: "signedIn",
			gateway: radius.gateway,
			organization: ORGANIZATION_NAME,
			user: USER,
		});
		const access = await accessOf(restored);
		assert.equal(access.organization, ORGANIZATION);
		assert.equal(await access.token(context), "access-1", "the carried credential's access token");
		assert.equal(radius.oauth.refreshes(), 0, "no refresh: the carried token is still good");
		await apply(restored, record!);
		await accountUntil(restored, (a) => a.status === "signedIn", "signed in again");
		assert.equal(await credentials(restored), 1, "the vault keeps the one credential kept");
	});

	it("replaces a sign-in the restored Pi had, of another person", async () => {
		radius.oauth.principal = "principal-0";
		await signIn(restored);
		const before = await accessOf(restored);
		radius.oauth.principal = PRINCIPAL;
		await signIn(fresh);
		await apply(restored, (await exported(fresh))!);
		const access = await accessOtherThan(restored, before);
		assert.equal(await access.token(context), "access-2", "the fresh Pi's credential, the second one issued");
		assert.equal(await credentials(restored), 1, "the restored sign-in's credential left the vault");
	});

	it("replaces a sign-in of the same account the restored Pi can read, its grant revoked since", async () => {
		await signIn(restored);
		const before = await accessOf(restored);
		assert.equal(await before.token(context), "access-1", "the restored Pi's own grant");
		await signIn(fresh);
		radius.oauth.valid.delete("access-1");
		const record = (await exported(fresh))!;
		await apply(restored, record);
		const access = await accessOtherThan(restored, before);
		assert.equal(await access.token(context), "access-2", "the fresh Pi's working grant, not the revoked one");
		assert.equal(await credentials(restored), 1, "the revoked grant left the vault");
		await apply(restored, record);
		assert.equal((await restored.host.registry(RadiusAccess, context)).value, access, "applied again: kept as it is");
		assert.equal(radius.oauth.refreshes(), 0);
	});

	it("leaves a sign-out after the apply as it is when the same record is applied again", async () => {
		await signIn(fresh);
		const record = (await exported(fresh))!;
		await apply(restored, record);
		await accountUntil(restored, (a) => a.status === "signedIn", "the restored Pi signed in");
		await asOwner(restored, (account, ctx) => account.signOut({}, ctx));
		await apply(restored, record);
		assert.deepEqual(await accountUntil(restored, () => true, "the account"), { status: "signedOut" });
		assert.equal(await credentials(restored), 0, "nothing kept");
	});

	it("leaves another account chosen after the apply as it is when the same record is applied again", async () => {
		await signIn(fresh);
		const record = (await exported(fresh))!;
		await apply(restored, record);
		const adopted = await accessOf(restored);
		radius.oauth.principal = "principal-0";
		await signIn(restored);
		const chosen = await accessOtherThan(restored, adopted);
		assert.equal(chosen.principal, "principal-0");
		await apply(restored, record);
		assert.equal((await restored.host.registry(RadiusAccess, context)).value, chosen, "the chosen sign-in stays");
	});

	it("carries the grant as a refresh during the restore's pull left it: the restored Pi uses it, no sign-in again", async () => {
		radius.oauth.expiresIn = 0;
		await signIn(fresh);
		const record = (await exported(fresh))!;
		await (await accessOf(fresh)).token(context);
		const refreshes = radius.oauth.refreshes();
		assert.ok(refreshes > 0, "the pull's request refreshed the grant, its refresh token rotated");
		const last = await fresh.host.root(async (ctx) => (await carryOver(fresh)).refreshed!(ctx), context);
		assert.notEqual(last, null);
		assert.notDeepEqual(last, record);
		radius.oauth.expiresIn = 3600;
		await apply(restored, last);
		await accountUntil(restored, (a) => a.status === "signedIn", "the restored Pi signed in");
		assert.match(await (await accessOf(restored)).token(context), /^access-/, "a working bearer");
		assert.equal(radius.oauth.refreshes(), refreshes + 1, "refreshed with the carried, newest refresh token");
	});

	it("refreshes a carried access token that expired, with its refresh token", async () => {
		await signIn(fresh);
		const record = expired((await exported(fresh))!);
		await apply(restored, record);
		await accountUntil(restored, (a) => a.status === "signedIn", "the restored Pi signed in");
		assert.equal(await (await accessOf(restored)).token(context), "access-2", "the refreshed access token");
		assert.equal(radius.oauth.refreshes(), 1);
	});

	it("refuses a carried credential that names another organization than its pin", async () => {
		await signIn(fresh);
		const record = expired((await exported(fresh))!);
		radius.oauth.organization = "org-2";
		await apply(restored, record);
		const account = await accountUntil(restored, (a) => a.status !== "signedOut", "the restored Pi's sign-in");
		assert.deepEqual(account, {
			status: "signInAgain",
			why: "otherAccount",
			gateway: radius.gateway,
			organization: ORGANIZATION_NAME,
			user: USER,
		});
		assert.equal((await restored.host.registry(RadiusAccess, context)).value, undefined, "no access");
	});

	it("drops, reported, a carried sign-in of another gateway than the restored Pi's, without failing the restore", async () => {
		await signIn(fresh);
		const record = (await exported(fresh))!;
		const logged = mock.method(console, "error", () => {});
		try {
			await apply(restored, { ...record, gateway: "http://127.0.0.1:1" });
		} finally {
			logged.mock.restore();
		}
		const lines = logged.mock.calls.map((call) => String(call.arguments[0]));
		assert.ok(
			lines.some((line) => line.includes("another gateway")),
			"reported",
		);
		assert.deepEqual(await accountUntil(restored, () => true, "the restored Pi's account"), { status: "signedOut" });
		assert.equal(await credentials(restored), 0, "nothing kept");
	});

	it("opens a signed-in Pi's version 1 sign-in document as signed in, nothing adopted, then adopts a carried record", async () => {
		radius.oauth.principal = "principal-0";
		await signIn(restored);
		const before = await (await restored.host.get(RadiusCredential, {}, context)).current.value;
		assert.equal(before?.status, "signedIn");
		const access = await accessOf(restored);
		const identity = {
			signIn: before!.signIn,
			gateway: access.gateway,
			principal: access.principal,
			organization: access.organization,
			organizationName: ORGANIZATION_NAME,
			user: USER,
		};
		await restored.stop(context);
		await asVersion1(restored.dataDir, { kind: "signedIn", identity });
		restored = await testServer({ dataDir: restored.dataDir, leaveOut }, context);
		const account = await accountUntil(restored, (a) => a.status !== "signedOut", "the upgraded Pi's sign-in");
		assert.deepEqual(account, {
			status: "signedIn",
			gateway: radius.gateway,
			organization: ORGANIZATION_NAME,
			user: USER,
		});
		const kept = await accessOf(restored);
		assert.equal(kept.principal, "principal-0", "the identity version 1 kept");
		assert.equal(await kept.token(context), "access-1", "its credential still works");
		const current = await (await restored.host.get(RadiusCredential, {}, context)).current.value;
		assert.equal(current?.signIn, identity.signIn, "the same sign-in");
		radius.oauth.principal = PRINCIPAL;
		await signIn(fresh);
		await apply(restored, (await exported(fresh))!);
		const adopted = await accessOtherThan(restored, kept);
		assert.equal(adopted.principal, PRINCIPAL, "the carried record adopted: none was marked adopted");
		assert.equal(await adopted.token(context), "access-2");
		assert.equal(await credentials(restored), 1);
	});
});

/** `record` with its access token expired: past its expiry, and no longer taken by Radius. */
function expired(record: unknown): CarriedSignIn {
	const carried = record as CarriedSignIn;
	const credential = carried.credential as { access: string; expires: number };
	radius.oauth.valid.delete(credential.access);
	return { ...carried, credential: { ...credential, expires: Date.now() - 1000 } };
}

/** `server`'s access once it is another than `before`. */
async function accessOtherThan(server: TestServer, before: RadiusAccessValue): Promise<RadiusAccessValue> {
	const access = await server.host.registry(RadiusAccess, context);
	return (await until(access, (value) => value !== undefined && value !== before, within("the new access", context)))!;
}

/** Version 1's sign-in schemas, as that version declared them: the identity and the state, no `consumed`. */
const IdentityV1 = obj({
	signIn: str(),
	gateway: str(),
	principal: str(),
	organization: str(),
	organizationName: str(),
	user: str(),
});
const StateV1 = union([
	obj({ kind: lit("signedOut") }),
	obj({ kind: lit("signedIn"), identity: IdentityV1 }),
	obj({ kind: lit("otherAccount"), identity: IdentityV1 }),
]);
const KeptV1 = radiusPlugin.document("global-sign-in", {
	schema: obj({ state: StateV1 }),
	version: 1,
	initial: () => ({ state: { kind: "signedOut" as const } }),
	persist: true,
	checkpointWhen: () => true,
});

/** An object of the sign-in's own name writing version 1's document. */
const OldSignIn = radiusPlugin.local("account-sign-in", {
	version: 3,
	params: {},
	members: { put: method(obj({ state: StateV1 })) },
});

const oldFacet = defineFacet((host) => {
	host.serve(OldSignIn, (_params, self) => {
		const kept = self.document(KeptV1);
		return {
			put: async (value, ctx) => {
				await kept.change((draft) => {
					draft.state = value.state;
				}, ctx);
				return null;
			},
		};
	});
});

/**
 * Puts the stopped server's sign-in document at `dataDir` back to version 1's, holding `state`: today's document goes
 * (a store refuses to open a newer version as an older one), then version 1's object writes its own.
 */
async function asVersion1(dataDir: string, state: Static<typeof StateV1>): Promise<void> {
	const path = join(dataDir, "server", "store.sqlite");
	const db = new DatabaseSync(path);
	try {
		const ids = "SELECT id FROM chord_documents WHERE kind LIKE '%global-sign-in'";
		const gone = db.prepare(`DELETE FROM chord_revisions WHERE document_id IN (${ids})`).run();
		db.prepare(`DELETE FROM chord_documents WHERE id IN (${ids})`).run();
		assert.ok(Number(gone.changes) > 0, "today's document was there");
	} finally {
		db.close();
	}
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host: Host<PiRoamPrincipal> = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: radiusPlugin.name, facet: oldFacet }], context);
		await (await host.get(OldSignIn, {}, context)).put({ state }, context);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
