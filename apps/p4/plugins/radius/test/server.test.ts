// The Radius plugin's sign-in on a real server against a stand-in Radius's sign-in side: the Pi's one sign-in to
// Radius, a pointer at a Radius account (a `pi.providers.radius` model provider). An owner signs it in with a finished
// OAuth sign-in of the account's flow (the plugin makes the account, "Radius", in their name, then who it is) or with
// an OAuth account in Pi they manage; an API-key sign-in or account is refused; only an owner signs in, picks an
// account and signs out; Manage is an Admin's. `RadiusAccess` follows it live (the account's access token; a new
// sign-in a new access, the old one's tokens refused); signing out leaves the account, offered first next time;
// deleting the account signs the Pi out; an account Radius no longer refreshes says its session ended; another person's
// account behind it (checked again after a restart), an API key, or another gateway asks for a sign-in again. The
// sign-in is kept across a restart and a reload of the plugin, and its server commands sign in by device code, answer
// it and sign out, and stop quietly with the server.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type IdOf,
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
import type { AttemptId } from "@earendil-works/p4/v1/auth";
import type { ProviderId } from "@earendil-works/p4/v1/providers";
import { makeWorkspace, OneThing, ServerCommands, Things } from "@earendil-works/p4/v1/server";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	owner as machineOwner,
	person,
	type TestServer,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/p4/v1/testing";
import {
	ORGANIZATION,
	ORGANIZATION_NAME,
	type StandInRadius,
	signInRadius,
	startOAuthRadius,
	USER,
	USER_CODE,
	vaultSeeded,
} from "../../../test/radius-stand-in.ts";
import { kindE2E } from "../../../test/things/kind-e2e.ts";
import { eventually } from "../../../test/until.ts";
import { RadiusAccess, type RadiusAccessValue } from "../contract.server.ts";
import { type AccountState, RadiusAccount } from "../contract.ts";
import { LOGIN_FLOW, RadiusLogin } from "../own.ts";

let radius: StandInRadius;
let t: TestServer;
/** A person's principal. */
type Person = Extract<P4Principal, { kind: "person" }>;

let owner: Person;
let pi: WorkspaceId;

beforeEach(async () => {
	radius = await startOAuthRadius();
	process.env.P4_RADIUS_GATEWAY = radius.gateway;
	t = await testServer({}, context);
	owner = await machineOwner(t, context);
	pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	await vaultSeeded(t.host, context);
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

/**
 * `who`'s finished sign-in of the Radius account's flow by `method`: by OAuth with a device code (the stand-in approves
 * at once), or by API key `"radius-key"`.
 */
function finishedSignIn(method: "oauth" | "api_key", who: Person = owner): Promise<AttemptId> {
	return t.host.root(
		async (ctx) => {
			const signIns = await ctx.get(CredentialSignIns, { person: who.person });
			const attempt = await signIns.start({ flow: LOGIN_FLOW, method }, ctx);
			const asked = await until(
				signIns.attempt,
				(now) => now?.status === "working" && now.prompt !== null,
				within("the sign-in's question", ctx),
			);
			const prompt = asked?.status === "working" ? asked.prompt : null;
			await signIns.answer(
				{ prompt: prompt!.prompt, value: method === "oauth" ? "device-code" : "radius-key" },
				ctx,
			);
			await until(signIns.attempt, (now) => now?.status === "done", within("the sign-in done", ctx));
			return attempt;
		},
		context,
		{ principal: who },
	);
}

/** A Radius account in Pi named `name`, made by the owner with finished sign-in `attempt`. */
function makeAccount(attempt: AttemptId, name: string): Promise<ProviderId> {
	return t.host.root(
		async (ctx) => {
			const at = withTicks(await ctx.get(Workspace, { workspace: pi }), "make");
			const made = await at!.makeThing({ kind: RadiusLogin.name, name, input: { attempt } }, ctx);
			// A Radius account is a model provider.
			return made.thing as ProviderId;
		},
		context,
		{ principal: owner },
	);
}

/** Runs `fn` with Radius account `provider` held in Pi as `who`, with Manage (where its sign-in again is). */
function asAccountManager<T>(
	provider: ProviderId,
	who: Person,
	fn: (manage: WithTicks<typeof RadiusLogin.contract, ["manage"]>, ctx: Ctx<P4Principal>) => Promise<T>,
): Promise<T> {
	return t.host.root(
		async (ctx) => {
			const ref = await ctx.get(RadiusLogin.contract, {
				workspace: pi,
				thing: provider as IdOf<typeof RadiusLogin>,
			});
			const manage = withTicks(ref, "manage");
			if (manage === undefined) throw new Error("test: no Manage on the Radius account");
			return fn(manage, ctx);
		},
		context,
		{ principal: who },
	);
}

/** Waits until the Radius thing's sign-in passes `done`; the sign-in then. */
function accountUntil(done: (account: AccountState) => boolean, what: string): Promise<AccountState> {
	return asManager((account, ctx) => until(account.account, done, within(what, ctx)));
}

/** The base's Radius access now, once it passes `done`. */
async function accessUntil(
	done: (access: RadiusAccessValue | undefined) => boolean,
	what: string,
): Promise<RadiusAccessValue | undefined> {
	return until(await t.host.registry(RadiusAccess, context), done, within(what, context));
}

/** Signs the Pi in with a new OAuth sign-in as the owner: the access then. */
async function signIn(): Promise<RadiusAccessValue> {
	const attempt = await finishedSignIn("oauth");
	await asManager((account, ctx) => account.signIn({ attempt }, ctx));
	return (await accessUntil((value) => value !== undefined, "the access"))!;
}

/** The Radius accounts living in Pi: their ids and names. */
async function accountsInPi(): Promise<readonly { readonly thing: ThingId; readonly name: string }[]> {
	const store = await thingsStore(t.host, context);
	return (await store.placesIn(pi, context))
		.filter((place) => place.kind === RadiusLogin.name)
		.map(({ thing, name }) => ({ thing, name }));
}

/** A refusal whose message is `key`. */
function saying(key: string) {
	return (error: { details?: { message?: { key?: string } } }) => error.details?.message?.key === key;
}

describe("the Pi's sign-in to Radius", () => {
	it("signs in with a finished OAuth sign-in: a Radius account named Radius, then who it is, and RadiusAccess its token", async () => {
		assert.equal((await t.host.registry(RadiusAccess, context)).value, undefined);
		assert.deepEqual(await accountUntil(() => true, "the sign-in"), { status: "signedOut", last: null });
		const access = await signIn();
		const accounts = await accountsInPi();
		assert.deepEqual(
			accounts.map(({ name }) => name),
			["Radius"],
			"one Radius account in Pi",
		);
		const shown = await accountUntil((now) => now.status === "signedIn", "signed in");
		assert.deepEqual(shown, {
			status: "signedIn",
			provider: accounts[0]!.thing,
			gateway: radius.gateway,
			organization: ORGANIZATION_NAME,
			user: USER,
		});
		assert.equal(access.gateway, radius.gateway);
		assert.equal(access.organization, ORGANIZATION);
		assert.equal(await access.token(context), "access-1");
	});

	it("refuses an API-key sign-in: it can't sign the Pi in", async () => {
		const attempt = await finishedSignIn("api_key");
		await assert.rejects(
			asManager((account, ctx) => account.signIn({ attempt }, ctx)),
			saying("apiKey"),
			"an API-key sign-in is refused",
		);
		assert.deepEqual(await accountsInPi(), [], "no account made");
	});

	it("signs in with an OAuth Radius account in Pi, and refuses one by API key", async () => {
		const byKey = await makeAccount(await finishedSignIn("api_key"), "Key");
		await assert.rejects(
			asManager((account, ctx) => account.signInWith({ provider: byKey }, ctx)),
			saying("apiKey"),
			"an account by API key is refused",
		);
		const mine = await makeAccount(await finishedSignIn("oauth"), "Mine");
		await asManager((account, ctx) => account.signInWith({ provider: mine }, ctx));
		const shown = await accountUntil((now) => now.status === "signedIn", "signed in");
		assert.equal(shown.status === "signedIn" && shown.provider, mine);
		assert.equal(await (await accessUntil((value) => value !== undefined, "the access"))?.token(context), "access-1");
	});

	it("is an owner's: anyone else with Manage is refused", async () => {
		const admin = await person(t, { name: "Ada", in: [pi], role: "admin" }, context);
		const attempt = await finishedSignIn("oauth", admin);
		await assert.rejects(
			asManager((account, ctx) => account.signIn({ attempt }, ctx), admin),
			(error: { code?: string; details?: { message?: { key?: string } } }) =>
				error.code === "forbidden" && error.details?.message?.key === "ownerOnly",
			"only an owner signs the Pi in",
		);
		await signIn();
		await assert.rejects(
			asManager((account, ctx) => account.signOut({}, ctx), admin),
			{ code: "forbidden" },
		);
	});

	it("is Manage's only: an Editor of Pi and a session's agents are denied it", async () => {
		const ed = await person(t, { name: "Ed", in: [pi] }, context);
		const session = await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const input = { model: null, location: null };
			const by = { kind: "person", person: owner.person } as const;
			return (await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Work", input, by }, ctx))
				.workspace;
		}, context);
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

	it("signs out: RadiusAccess goes and its tokens are refused; the account stays, offered first", async () => {
		const access = await signIn();
		const [account] = await accountsInPi();
		await asManager((radiusThing, ctx) => radiusThing.signOut({}, ctx));
		const out = await accountUntil((now) => now.status === "signedOut", "signed out");
		assert.deepEqual(out, { status: "signedOut", last: account!.thing });
		await accessUntil((value) => value === undefined, "the access gone");
		await assert.rejects(access.token(context), saying("notSignedIn"));
		assert.equal((await accountsInPi()).length, 1, "the account stays");
	});

	it("gives a new access for a new sign-in, whose tokens the old access no longer gets", async () => {
		const first = await signIn();
		const attempt = await finishedSignIn("oauth");
		await asManager((account, ctx) => account.signIn({ attempt }, ctx));
		const second = await accessUntil((value) => value !== undefined && value !== first, "the new access");
		assert.equal(await second?.token(context), "access-2");
		await assert.rejects(first.token(context), saying("notSignedIn"), "the old access's tokens are refused");
	});

	it("signs out when its account is deleted", async () => {
		await signIn();
		const [account] = await accountsInPi();
		await t.host.root(async (ctx) => (await ctx.get(Things, {})).remove({ thing: account!.thing }, ctx), context);
		await accountUntil((now) => now.status === "signedOut" && now.last === null, "signed out once the account went");
		await accessUntil((value) => value === undefined, "the access gone");
	});

	it("says its session ended once Radius refuses its account's refresh", async () => {
		// Access tokens that expire at once: every token asked for needs a refresh.
		radius.oauth.expiresIn = 0;
		const access = await signIn();
		radius.oauth.refuseRefresh = true;
		await assert.rejects(access.token(context), saying("accountFailed"));
		const shown = await accountUntil(
			(now) => now.status === "signInAgain" && now.why === "sessionEnded",
			"its session ended",
		);
		assert.equal(shown.status === "signInAgain" && shown.user, USER);
	});

	it("never answers a bearer of another account: an account signed in again by someone else asks for a sign-in again", async () => {
		const access = await signIn();
		assert.equal(access.principal, "principal-1", "the access names the verified principal");
		const [account] = await accountsInPi();
		const admin = await person(t, { name: "Ada", in: [pi], role: "admin" }, context);
		radius.oauth.organization = "org-2";
		const attempt = await finishedSignIn("oauth", admin);
		await asAccountManager(account!.thing as ProviderId, admin, (manage, ctx) =>
			manage.signInAgain({ attempt }, ctx),
		);
		await assert.rejects(access.token(context), saying("otherAccount"), "refused for another account");
		const again = await accountUntil((now) => now.status === "signInAgain", "to sign in again");
		assert.equal(again.status === "signInAgain" && again.why, "otherAccount");
		await accessUntil((value) => value === undefined, "the access gone");
		// Using the account as it is now takes its Radius account.
		await asManager((radiusThing, ctx) => radiusThing.signInWith({ provider: account!.thing as ProviderId }, ctx));
		const now = await accessUntil((value) => value !== undefined, "signed in again");
		assert.equal(now?.organization, "org-2");
	});

	it("answers a bearer only when authorize answered an OAuth credential: an account by API key asks for a sign-in again", async () => {
		const access = await signIn();
		const [account] = await accountsInPi();
		const attempt = await finishedSignIn("api_key");
		await asAccountManager(account!.thing as ProviderId, owner, (manage, ctx) =>
			manage.signInAgain({ attempt }, ctx),
		);
		await eventually(
			async () =>
				access.token(context).then(
					() => "answered",
					(error: { details?: { message?: { key?: string } } }) => error.details?.message?.key,
				),
			(answer) => answer === "apiKey",
		);
		const again = await accountUntil((now) => now.status === "signInAgain", "to sign in again for its API key");
		assert.equal(again.status === "signInAgain" && again.why, "apiKey");
	});

	it("asks for a sign-in again after Radius changed for this Pi (another gateway), refusing the account as it is", async () => {
		await signIn();
		const other = await startOAuthRadius();
		try {
			process.env.P4_RADIUS_GATEWAY = other.gateway;
			t = await t.restart(context);
			owner = await machineOwner(t, context);
			const again = await accountUntil((now) => now.status === "signInAgain", "to sign in again");
			assert.equal(again.status === "signInAgain" && again.why, "otherGateway");
			assert.equal(again.status === "signInAgain" && again.gateway, radius.gateway);
			assert.equal((await t.host.registry(RadiusAccess, context)).value, undefined, "no access");
			// The account as it is (made under the other gateway) is refused before its token reaches this one.
			const [account] = await accountsInPi();
			await assert.rejects(
				asManager((radiusThing, ctx) => radiusThing.signInWith({ provider: account!.thing as ProviderId }, ctx)),
				saying("accountFailed"),
			);
			assert.deepEqual([other.oauth.contexts(), other.oauth.refreshes()], [0, 0], "nothing sent to the new gateway");
		} finally {
			await other.close();
		}
	});

	it("refuses an account another gateway issued: signing in with it asks for a sign-in again, sending nothing", async () => {
		// A credential another Radius issued, held for the owner and made an account in Pi.
		const credential = {
			type: "oauth",
			access: "other-access",
			refresh: "other-refresh",
			expires: Date.now() + 3_600_000,
			gateway: "https://radius.other.example",
		};
		const held = await t.host.root(
			async (ctx) =>
				(await ctx.get(CredentialSignIns, { person: owner.person })).hold({ flow: LOGIN_FLOW, credential }, ctx),
			context,
			{ principal: owner },
		);
		const other = await makeAccount(held, "Other");
		const sent = { contexts: radius.oauth.contexts(), refreshes: radius.oauth.refreshes() };
		await assert.rejects(
			asManager((account, ctx) => account.signInWith({ provider: other }, ctx)),
			saying("accountFailed"),
			"refused, saying to sign in again",
		);
		assert.deepEqual(await accountUntil(() => true, "the sign-in"), { status: "signedOut", last: null });
		assert.deepEqual(
			{ contexts: radius.oauth.contexts(), refreshes: radius.oauth.refreshes() },
			sent,
			"nothing sent to this Pi's gateway",
		);
		await asAccountManager(other, owner, (manage, ctx) =>
			until(manage.info, (info) => info.status === "signInAgain", within("the account says to sign in again", ctx)),
		);
	});

	it("refuses a token asked before a sign-out once the sign-out came", async () => {
		radius.oauth.expiresIn = 0;
		const access = await signIn();
		// The next bearer is new (each one expires at once): its verification is held while the Pi signs out.
		let release = () => {};
		radius.oauth.holdContext = new Promise<void>((resolve) => {
			release = resolve;
		});
		const before = radius.oauth.contexts();
		const asked = access.token(context).then(
			() => "answered",
			(error: { details?: { message?: { key?: string } } }) => error.details?.message?.key,
		);
		await eventually(
			async () => radius.oauth.contexts(),
			(now) => now > before,
		);
		await asManager((account, ctx) => account.signOut({}, ctx));
		release();
		assert.equal(await asked, "notSignedIn", "the token is refused once signed out");
	});

	it("asks its account once for every caller asking meanwhile", async () => {
		radius.oauth.expiresIn = 0;
		const access = await signIn();
		const before = radius.oauth.refreshes();
		const tokens = await Promise.all([access.token(context), access.token(context), access.token(context)]);
		assert.equal(radius.oauth.refreshes(), before + 1, "one refresh for every caller asking meanwhile");
		assert.equal(new Set(tokens).size, 1);
	});

	it("is kept across a restart", async () => {
		await signIn();
		t = await t.restart(context);
		owner = await machineOwner(t, context);
		await accountUntil((now) => now.status === "signedIn", "signed in after the restart");
		const access = await accessUntil((value) => value !== undefined, "the access after the restart");
		assert.equal(await access?.token(context), "access-1");
	});

	it("answers the owner's commands: status, sign-in by device code, and sign-out", async () => {
		radius.oauth.approveAtOnce = false;
		const commands = (await t.host.registry(ServerCommands, context)).value;
		const run = (name: string) => commands.get(name)!.run(context) as Promise<{ status: string; code?: string }>;
		assert.deepEqual(await run("radius-status"), { status: "signedOut", problem: null });
		const started = await run("radius-login");
		assert.equal(started.status, "signingIn");
		assert.equal(started.code, USER_CODE);
		radius.oauth.approve();
		await eventually(
			async () => (await run("radius-status")).status,
			(status) => status === "signedIn",
		);
		assert.deepEqual(await run("radius-logout"), { status: "signedOut", problem: null });
		assert.equal((await accountsInPi()).length, 1, "the command's account stays");
	});
});

describe("the commands' sign-in", () => {
	/** Runs the owner's command `name`: its answer. */
	const run = async (name: string) =>
		(await (await t.host.registry(ServerCommands, context)).value.get(name)!.run(context)) as {
			status: string;
			problem?: unknown;
		};

	it("ends with the server: a device sign-in waiting when it stops throws nothing and writes nothing after", async () => {
		radius.oauth.approveAtOnce = false;
		const unhandled: unknown[] = [];
		const keep = (reason: unknown) => unhandled.push(reason);
		process.on("unhandledRejection", keep);
		try {
			assert.equal((await run("radius-login")).status, "signingIn");
			// The stop ends the object, and with it the sign-in's flow, while it waits for the owner's approval.
			t = await t.restart(context);
			owner = await machineOwner(t, context);
			// The flow's end settles in the turns after the stop.
			await new Promise((resolve) => setTimeout(resolve, 200));
		} finally {
			process.off("unhandledRejection", keep);
		}
		assert.deepEqual(unhandled, []);
		assert.deepEqual(await run("radius-status"), { status: "signedOut", problem: null });
	});

	it("a new choice (a sign-in, as a sign-out) ends the commands' sign-in under way: it makes no account", async () => {
		const mine = await makeAccount(await finishedSignIn("oauth"), "Mine");
		radius.oauth.approveAtOnce = false;
		assert.equal((await run("radius-login")).status, "signingIn");
		await asManager((account, ctx) => account.signInWith({ provider: mine }, ctx));
		assert.equal((await run("radius-status")).status, "signedIn", "the commands' sign-in ended");
		radius.oauth.approve();
		// pi-ai's device flow asks about once a second: past its next ask.
		await new Promise((resolve) => setTimeout(resolve, 1_500));
		assert.equal((await accountsInPi()).length, 1, "no account made by the commands' sign-in");
		const shown = await accountUntil((now) => now.status === "signedIn", "signed in");
		assert.equal(shown.status === "signedIn" && shown.provider, mine);
	});

	it("a choice made while the commands' sign-in signs in wins over it", async () => {
		const mine = await makeAccount(await finishedSignIn("oauth"), "Mine");
		// The commands' sign-in is approved at once; its check of who it is waits while the owner picks "Mine".
		let release = () => {};
		radius.oauth.holdContext = new Promise<void>((resolve) => {
			release = resolve;
		});
		const before = radius.oauth.contexts();
		await run("radius-login");
		await eventually(
			async () => radius.oauth.contexts(),
			(now) => now > before,
		);
		await asManager((account, ctx) => account.signInWith({ provider: mine }, ctx));
		release();
		await eventually(
			async () => (await run("radius-status")).status,
			(status) => status !== "signingIn",
		);
		const shown = await accountUntil((now) => now.status === "signedIn", "signed in");
		assert.equal(shown.status === "signedIn" && shown.provider, mine, "the owner's choice stands");
	});

	it("shows and logs nothing of what the gateway answered a failed sign-in", async () => {
		const sentinel = "sentinel-gateway-body-4b1d";
		radius.oauth.failDevice = sentinel;
		// The server's log: `reportError` writes its lines to stderr.
		const logged: string[] = [];
		const write = console.error;
		console.error = (...line: unknown[]) => {
			logged.push(line.map(String).join(" "));
		};
		let answer: Awaited<ReturnType<typeof run>>;
		try {
			answer = await run("radius-login");
		} finally {
			console.error = write;
		}
		assert.equal(answer.status, "signedOut");
		assert.equal(JSON.stringify(answer).includes(sentinel), false, "not in the command's answer");
		assert.ok(
			logged.some((line) => line.includes("radius: a sign-in did not start")),
			"the failure is logged",
		);
		assert.equal(logged.join("\n").includes(sentinel), false, "not in the server's log");
		assert.equal(JSON.stringify(t.errors).includes(sentinel), false, "not in the server's reports");
	});
});

describe("a reload of the Radius plugin", () => {
	it("keeps the sign-in and its access", async () => {
		const e = await kindE2E(context);
		try {
			const access = await signInRadius(e.t.host, context);
			const reloaded = await e.reload("radius");
			assert.equal(reloaded.stopped, undefined, "the reload applied");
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
});
