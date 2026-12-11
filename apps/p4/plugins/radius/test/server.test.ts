// The Radius plugin on a real server against a stand-in Radius's sign-in side: the Pi's one Radius sign-in (a device
// code an owner starts and approves at Radius, then who it is; a declined code says so; only an owner signs in, cancels
// and signs out; Manage is an Admin's, and anyone but an owner sees no device code), `RadiusAccess` following it live
// (a fresh access token, refreshed once for every caller asking meanwhile, the rotated refresh token kept also when the
// plugin reloads mid-refresh; a refused refresh asks to sign in again and takes the access away; a new sign-in a new
// access, the old one's tokens refused; signing out removes the credential from the vault), the sign-in kept across a
// restart and a reload of the plugin, its server commands, and the Radius model provider over it (only an owner makes
// one; signed out it says so and refuses requests; signed in, a request's auth is the sign-in's access token at the
// signed-in gateway).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type KindName,
	type P4Principal,
	sessionOf,
	type ThingId,
	until,
	type WithTicks,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { makeWorkspace, OneThing, ServerCommands, ThingRecords, Things } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids, owner as machineOwner, person, type TestServer, testServer } from "@earendil-works/p4/v1/testing";
import { kindE2E } from "../../../test/things/kind-e2e.ts";
import { eventually, within } from "../../../test/until.ts";
import { RadiusAccess, type RadiusAccessValue } from "../contract.server.ts";
import { type AccountState, RadiusAccount, RadiusModelProvider } from "../contract.ts";
import {
	ORGANIZATION,
	ORGANIZATION_NAME,
	type StandInRadius,
	signInRadius,
	startOAuthRadius,
	USER,
	USER_CODE,
} from "./oauth-stand-in.ts";
import { syncNow } from "./radius-world.ts";

/** The secrets plugin's records' owner on the things store: its name. */
const SECRETS_OWNER = ids.plugin("pi.secrets");

let radius: StandInRadius;
let t: TestServer;
let owner: Extract<P4Principal, { kind: "person" }>;
let pi: WorkspaceId;

beforeEach(async () => {
	radius = await startOAuthRadius();
	process.env.P4_RADIUS_GATEWAY = radius.gateway;
	t = await testServer({}, context);
	owner = await machineOwner(t, context);
	pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
});

afterEach(async () => {
	// The case's own: what closing the server reports is not.
	const errors = [...(t?.errors ?? [])];
	await t?.close(context);
	await radius?.close();
	delete process.env.P4_RADIUS_GATEWAY;
	assert.deepEqual(errors, []);
});

/** The Radius thing as a Manage holder holds it. */
type Managed = WithTicks<typeof RadiusAccount.contract, ["manage"]>;

/** Runs `fn` with the Radius thing held as `principal` (the owner by default). */
function asManager<T>(fn: (account: Managed, ctx: Ctx<P4Principal>) => Promise<T>, principal: P4Principal = owner) {
	return t.host.root(
		async (ctx) => {
			const thing = await oneOf(RadiusAccount.name, ctx);
			const managed = withTicks(await ctx.get(RadiusAccount.contract, { workspace: pi, thing }), "manage");
			if (managed === undefined) throw new Error("test: no Manage on the Radius thing");
			return fn(managed, ctx);
		},
		context,
		{ principal },
	);
}

/** The one thing of `kind` in Pi, once made. */
async function oneOf(kind: KindName, ctx: Ctx<P4Principal>): Promise<ThingId> {
	return until((await ctx.get(OneThing, { kind })).thing, (thing) => thing !== "", within(`the one ${kind}`, ctx));
}

/** Makes session "Work" in Pi by the owner; its workspace. */
function newSession(): Promise<WorkspaceId> {
	return t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const input = { model: null, location: null };
		const by = { kind: "person", person: owner.person } as const;
		return (await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Work", input, by }, ctx)).workspace;
	}, context);
}

/** Waits until the Radius thing's account passes `done`; its state then. */
function accountUntil(done: (account: AccountState) => boolean, what: string): Promise<AccountState> {
	return asManager((account, ctx) => until(account.account, done, within(what, ctx)));
}

/** The base's Radius access now, once it passes `done`. */
async function accessUntil(
	done: (access: RadiusAccessValue | undefined) => boolean,
	what: string,
): Promise<RadiusAccessValue | undefined> {
	const access = await t.host.registry(RadiusAccess, context);
	return until(access, done, within(what, context));
}

/**
 * Signs the Pi in as the owner, approved at once; the access then, once the machines' sync, which asks for a token at
 * the sign-in, passed.
 */
async function signIn(): Promise<RadiusAccessValue> {
	await asManager((account, ctx) => account.signIn({}, ctx));
	await accountUntil((account) => account.status === "signedIn", "signed in");
	const access = await accessUntil((value) => value !== undefined, "the access");
	await syncNow(t.host);
	return access!;
}

describe("the Pi's Radius sign-in", () => {
	it("signs in by device code: the code shows, then who it is, and RadiusAccess carries its access token", async () => {
		radius.oauth.approveAtOnce = false;
		assert.equal((await t.host.registry(RadiusAccess, context)).value, undefined);
		await asManager((account, ctx) => account.signIn({}, ctx));
		const code = await accountUntil((account) => account.status === "signingIn", "the code");
		assert.equal(code.status === "signingIn" && code.code, USER_CODE);
		assert.equal(code.status === "signingIn" && code.uri, `${radius.gateway}/device`);
		radius.oauth.approve();
		const signedIn = await accountUntil((account) => account.status === "signedIn", "signed in");
		assert.deepEqual(signedIn, {
			status: "signedIn",
			gateway: radius.gateway,
			organization: ORGANIZATION_NAME,
			user: USER,
		});
		const access = await accessUntil((value) => value !== undefined, "the access");
		assert.equal(access?.gateway, radius.gateway);
		assert.equal(access?.organization, ORGANIZATION);
		assert.equal(await access?.token(context), "access-1");
	});

	it("is an owner's: anyone else with Manage is refused", async () => {
		const admin = await person(t, { name: "Ada", in: [pi], role: "admin" }, context);
		await assert.rejects(
			asManager((account, ctx) => account.signIn({}, ctx), admin),
			(error: { code?: string; details?: { message?: { key?: string } } }) =>
				error.code === "forbidden" && error.details?.message?.key === "ownerOnly",
			"only an owner signs the Pi in",
		);
		assert.equal(radius.oauth.codes.length, 0);
	});

	it("is Manage's only: an Editor of Pi and a session's agents are denied it", async () => {
		const ed = await person(t, { name: "Ed", in: [pi] }, context);
		const session = await newSession();
		for (const principal of [ed, { kind: "worker", session: sessionOf(session) } as const]) {
			const managed = await t.host.root(
				async (ctx) => {
					const thing = await oneOf(RadiusAccount.name, ctx);
					const ref = await ctx.get(RadiusAccount.contract, { workspace: pi, thing }).catch(() => undefined);
					return ref === undefined ? undefined : withTicks(ref, "manage");
				},
				context,
				{ principal },
			);
			assert.equal(managed, undefined, `${principal.kind} has no Manage on the Radius thing`);
		}
	});

	it("shows anyone but an owner no device code, and leaves cancelling and signing out to an owner", async () => {
		radius.oauth.approveAtOnce = false;
		const admin = await person(t, { name: "Ada", in: [pi], role: "admin" }, context);
		await asManager((account, ctx) => account.signIn({}, ctx));
		await accountUntil((account) => account.status === "signingIn", "the code");
		const seen = await asManager(async (account) => account.account.value, admin);
		assert.deepEqual(seen.status === "signingIn" && [seen.code, seen.uri], [null, null], "no code for an Admin");
		await assert.rejects(
			asManager((account, ctx) => account.cancel({}, ctx), admin),
			{ code: "forbidden" },
		);
		radius.oauth.approve();
		await accountUntil((account) => account.status === "signedIn", "signed in");
		await assert.rejects(
			asManager((account, ctx) => account.signOut({}, ctx), admin),
			{ code: "forbidden" },
		);
	});

	it("says so when the code is declined, and can be cancelled", async () => {
		radius.oauth.approveAtOnce = false;
		await asManager((account, ctx) => account.signIn({}, ctx));
		await accountUntil((account) => account.status === "signingIn", "the code");
		radius.oauth.decline();
		const declined = await accountUntil(
			(account) => account.status === "signedOut" && account.problem !== null,
			"declined",
		);
		assert.equal(declined.status === "signedOut" && declined.problem?.message.key, "denied");
		await asManager((account, ctx) => account.signIn({}, ctx));
		await accountUntil((account) => account.status === "signingIn", "the second code");
		await asManager((account, ctx) => account.cancel({}, ctx));
		assert.deepEqual(await accountUntil((account) => account.status === "signedOut", "cancelled"), {
			status: "signedOut",
			problem: null,
		});
	});

	it("refreshes an expired access token once for every caller asking meanwhile", async () => {
		// Access tokens that expire at once: every token asked for needs a refresh.
		radius.oauth.expiresIn = 0;
		const access = await signIn();
		const before = radius.oauth.refreshes();
		const asked = await Promise.allSettled([access.token(context), access.token(context), access.token(context)]);
		assert.equal(radius.oauth.refreshes(), before + 1, "one refresh for every caller asking meanwhile");
		const tokens = asked.map((one) => (one.status === "fulfilled" ? one.value : one.reason));
		assert.equal(new Set(tokens).size, 1, "one token for every caller");
		assert.match(String(tokens[0]), /^access-\d+$/);
		// The rotated refresh token was kept: the next refresh uses it.
		assert.notEqual(await access.token(context), tokens[0]);
		assert.equal(radius.oauth.refreshes(), before + 2);
	});

	it("asks to sign in again when Radius refuses a refresh, and RadiusAccess goes", async () => {
		radius.oauth.expiresIn = 0;
		const access = await signIn();
		radius.oauth.refuseRefresh = true;
		await assert.rejects(access.token(context), (error: { details?: { message?: { key?: string } } }) => {
			return error.details?.message?.key === "signInRefused";
		});
		const again = await accountUntil((account) => account.status === "signInAgain", "the refused sign-in shown");
		assert.equal(again.status === "signInAgain" && again.user, USER);
		await accessUntil((value) => value === undefined, "the access gone");
	});

	it("gives a new access for a new sign-in, whose tokens the old access no longer gets", async () => {
		const first = await signIn();
		await asManager((account, ctx) => account.signIn({}, ctx));
		const second = await accessUntil((value) => value !== undefined && value !== first, "the new access");
		assert.equal(await second?.token(context), "access-2");
		await assert.rejects(first.token(context), (error: { details?: { message?: { key?: string } } }) => {
			return error.details?.message?.key === "notSignedIn";
		});
	});

	it("signs out: the credential leaves the vault and RadiusAccess goes", async () => {
		const access = await signIn();
		await asManager((account, ctx) => account.signOut({}, ctx));
		await accountUntil((account) => account.status === "signedOut", "signed out");
		await accessUntil((value) => value === undefined, "the access gone");
		await assert.rejects(access.token(context), (error: { details?: { message?: { key?: string } } }) => {
			return error.details?.message?.key === "notSignedIn";
		});
		const left = await t.host.root(async (ctx) => {
			const thing = await oneOf(RadiusAccount.name, ctx);
			return (await ctx.get(ThingRecords, {})).records.ofThing.page({ owner: SECRETS_OWNER, thing }, 10, ctx);
		}, context);
		assert.deepEqual(left.items, [], "the vault keeps no credential once signed out");
	});

	it("is kept across a restart", async () => {
		await signIn();
		t = await t.restart(context);
		owner = await machineOwner(t, context);
		await accountUntil((account) => account.status === "signedIn", "signed in after the restart");
		const access = await accessUntil((value) => value !== undefined, "the access after the restart");
		assert.equal(await access?.token(context), "access-1");
	});

	it("answers the owner's commands: status, login and logout", async () => {
		radius.oauth.approveAtOnce = false;
		const commands = (await t.host.registry(ServerCommands, context)).value;
		const run = (name: string) => commands.get(name)!.run(context);
		assert.deepEqual(await run("radius-status"), { status: "signedOut", problem: null });
		const login = (await run("radius-login")) as AccountState;
		assert.equal(login.status === "signingIn" && login.code, USER_CODE);
		radius.oauth.approve();
		await accountUntil((account) => account.status === "signedIn", "signed in");
		assert.equal(((await run("radius-status")) as AccountState).status, "signedIn");
		assert.deepEqual(await run("radius-logout"), { status: "signedOut", problem: null });
	});
});

describe("the Radius model provider", () => {
	it("is an owner's to make", async () => {
		const ed = await person(t, { name: "Ed", in: [pi] }, context);
		await assert.rejects(
			t.host.root(
				async (ctx) => {
					const make = withTicks(await ctx.get(Workspace, { workspace: pi }), "make");
					return make?.makeThing({ kind: RadiusModelProvider.name, name: "Radius", input: {} }, ctx);
				},
				context,
				{ principal: ed },
			),
			(error: { details?: { message?: { key?: string } } }) => error.details?.message?.key === "ownerOnlyProvider",
			"only an owner makes the Radius model provider",
		);
	});

	it("says sign in again and refuses requests while signed out; signed in, a request goes with the sign-in's token", async () => {
		const session = await newSession();
		const provider = await t.host.root(
			async (ctx) => {
				const make = withTicks(await ctx.get(Workspace, { workspace: session }), "make");
				return (await make!.makeThing({ kind: RadiusModelProvider.name, name: "Radius", input: {} }, ctx)).thing;
			},
			context,
			{ principal: owner },
		);
		const asAgents = <T>(
			fn: (held: WithTicks<typeof RadiusModelProvider.contract, ["use"]>, ctx: Ctx<P4Principal>) => Promise<T>,
		) =>
			t.host.root(
				async (ctx) => {
					const ref = await ctx.get(RadiusModelProvider.contract, { workspace: session, thing: provider });
					const use = withTicks(ref, "use");
					if (use === undefined) throw new Error("test: the session's agents have no Use");
					return fn(use, ctx);
				},
				context,
				{ principal: { kind: "worker", session: sessionOf(session) } },
			);
		const signedOut = await asAgents(async (use) => use.info.value);
		assert.equal(signedOut.status, "signInAgain");
		assert.equal(signedOut.providerType, "radius");
		assert.notEqual(signedOut.models.length, 0);
		await assert.rejects(
			asAgents((use, ctx) => use.authorize({}, ctx)),
			(error: { details?: { message?: { key?: string } } }) => {
				return error.details?.message?.key === "notSignedIn";
			},
		);
		await signIn();
		await asAgents((use, ctx) => until(use.info, (info) => info.status === "signedIn", within("signed in", ctx)));
		assert.deepEqual(
			await asAgents((use, ctx) => use.authorize({}, ctx)),
			{ auth: { apiKey: "access-1", baseUrl: `${radius.gateway}/v1` } },
			"a request goes with the sign-in's token, at the signed-in gateway",
		);
	});
});

describe("a reload of the Radius plugin", () => {
	it("keeps the sign-in and its access; a code showing is forgotten, signed out", async () => {
		const e = await kindE2E(context);
		try {
			const commands = async () => (await e.t.host.registry(ServerCommands, context)).value;
			radius.oauth.approveAtOnce = false;
			await (await commands()).get("radius-login")?.run(context);
			const reloaded = await e.reload("radius");
			assert.equal(reloaded.stopped, undefined, "the reload applied");
			assert.deepEqual(await (await commands()).get("radius-status")?.run(context), {
				status: "signedOut",
				problem: null,
			});
			radius.oauth.approveAtOnce = true;
			const access = await signInRadius(e.t.host, context);
			await e.reload("radius");
			const after = await until(
				await e.t.host.registry(RadiusAccess, context),
				(value) => value !== undefined && value !== access,
				within("the access after the reload", context),
			);
			assert.equal(await after?.token(context), "access-1", "the sign-in survives a reload");
			assert.deepEqual(e.t.errors, []);
		} finally {
			await e.close();
		}
	});

	it("saves a rotated credential though the plugin reloads during its refresh", async () => {
		const e = await kindE2E(context);
		try {
			// A first reload warms the build up: the refresh held below must be answered within its own request timeout
			// (30 s), however slow the machine.
			await e.reload("radius");
			radius.oauth.expiresIn = 0;
			const access = await signInRadius(e.t.host, context);
			// The machines' sync asks for a token at the sign-in too: its pass ends first.
			await syncNow(e.t.host);
			const before = radius.oauth.refreshes();
			let release = () => {};
			radius.oauth.holdRefresh = new Promise<void>((resolve) => {
				release = resolve;
			});
			const asked = access.token(context).catch((error: unknown) => error);
			await eventually(
				async () => radius.oauth.refreshes(),
				(refreshes) => refreshes === before + 1,
			);
			// Released once the reloaded plugin serves the sign-in: well within the refresh's own request timeout (30 s),
			// whatever the reload's build takes.
			const reloaded = e.reload("radius");
			const after = await until(
				await e.t.host.registry(RadiusAccess, context),
				(value) => value !== undefined && value !== access,
				within("the access after the reload", context),
			);
			radius.oauth.holdRefresh = undefined;
			release();
			assert.equal((await reloaded).stopped, undefined, "the reload applied");
			await asked;
			// The rotated refresh token was saved: the next refresh (the successor's sync may make it first) is taken.
			const next = await after?.token(context).catch((error: unknown) => error);
			assert.match(String(next), /^access-\d+$/, "the rotated credential was saved");
			assert.deepEqual(e.t.errors, []);
		} finally {
			await e.close();
		}
	});
});
