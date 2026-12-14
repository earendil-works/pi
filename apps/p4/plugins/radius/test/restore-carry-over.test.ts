// The Radius sign-in's carry-over of a restore (`restore-carry-over.ts`), on p4's real servers against the stand-in
// Radius's sign-in side: a signed-in Pi exports its sign-in with its credential, a signed-out one nothing; applied on
// another Pi (the restored one), it signs that Pi's Radius thing in as the same person, with the carried credential's
// access token and its vault holding one credential, also when applied again or over a sign-in the restored Pi had; a
// record this plugin did not export is refused.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type JsonValue,
	type P4Principal,
	type ThingId,
	until,
	type WithTicks,
	withTicks,
} from "@earendil-works/p4/v1";
import { OneThing, ThingRecords, Things } from "@earendil-works/p4/v1/server";
import { type RestoreCarryOver, RestoreCarryOvers } from "@earendil-works/p4/v1/server/backup";
import { ids, owner as machineOwner, type TestServer, testServer, within } from "@earendil-works/p4/v1/testing";
import {
	ORGANIZATION,
	ORGANIZATION_NAME,
	type StandInRadius,
	signInRadius,
	startOAuthRadius,
	USER,
} from "../../../test/radius-stand-in.ts";
import { RadiusAccess, type RadiusAccessValue } from "../contract.server.ts";
import { type AccountState, RadiusAccount } from "../contract.ts";

/** The secrets plugin's records' owner on the things store: its name. */
const SECRETS_OWNER = ids.plugin("pi.secrets");

let radius: StandInRadius;
/** The new Pi, whose first start signed in, and the restored one. */
let fresh: TestServer;
let restored: TestServer;

beforeEach(async () => {
	radius = await startOAuthRadius();
	process.env.P4_RADIUS_GATEWAY = radius.gateway;
	fresh = await testServer({}, context);
	restored = await testServer({}, context);
});

afterEach(async () => {
	const errors = [...(fresh?.errors ?? []), ...(restored?.errors ?? [])];
	await fresh?.close(context);
	await restored?.close(context);
	await radius?.close();
	delete process.env.P4_RADIUS_GATEWAY;
	assert.deepEqual(errors, []);
});

/** The Radius thing as a Manage holder holds it. */
type Managed = WithTicks<typeof RadiusAccount.contract, ["manage"]>;

/** Runs `fn` with the Radius thing on `t` held by its owner with Manage. */
async function asOwner<T>(t: TestServer, fn: (account: Managed, ctx: Ctx<P4Principal>) => Promise<T>): Promise<T> {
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
async function radiusThing(ctx: Ctx<P4Principal>): Promise<ThingId> {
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

/** Applies `record` on `t`. */
const apply = async (t: TestServer, record: JsonValue) =>
	t.host.root(async (ctx) => (await carryOver(t)).apply(record, ctx), context);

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

describe("the Radius sign-in carried over a restore", () => {
	it("is nothing while signed out", async () => {
		assert.equal(await exported(fresh), null);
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

	it("replaces a sign-in the restored Pi had", async () => {
		await signIn(restored);
		const before = await accessOf(restored);
		await signIn(fresh);
		await apply(restored, (await exported(fresh))!);
		const access = await accessOtherThan(restored, before);
		assert.equal(await access.token(context), "access-2", "the fresh Pi's credential, the second one issued");
		assert.equal(await credentials(restored), 1, "the restored sign-in's credential left the vault");
	});

	it("refuses a record it did not export", async () => {
		await assert.rejects(apply(restored, { gateway: "" }), /not one this plugin exported/);
		await accountUntil(restored, (a) => a.status === "signedOut", "still signed out");
	});
});

/** `server`'s access once it is another than `before`. */
async function accessOtherThan(server: TestServer, before: RadiusAccessValue): Promise<RadiusAccessValue> {
	const access = await server.host.registry(RadiusAccess, context);
	return (await until(access, (value) => value !== undefined && value !== before, within("the new access", context)))!;
}
