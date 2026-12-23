// The Pi's own Radius sign-in against a stand-in gateway. The owner's OAuth sign-in, by the page's flow or the
// commands, gives RadiusAccess the verified bearer, even without a model provider. A new sign-in, a sign-out or a
// change of gateway invalidates access. A refresh must still identify the same principal and organization. A later
// choice beats a slow one, and neither a failed sign-in nor a reload loses the current sign-in.
//
// The two cases that only read (the flows registered, who gets Manage: a person and a session of their own) share one
// server; every other case signs the Pi's one Radius thing in or out, so it starts its own (the reload's: kindE2E's).

import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type JsonValue,
	type KindName,
	type PiRoamPrincipal,
	sessionOf,
	type ThingId,
	until,
	type WithTicks,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type AttemptId, flowOf } from "@earendil-works/pi-roam/v1/auth";
import { builtInKindOf } from "@earendil-works/pi-roam/v1/providers";
import {
	makeThing,
	makeWorkspace,
	OneThing,
	ServerCommands,
	Things,
	thingIdFor,
} from "@earendil-works/pi-roam/v1/server";
import { CredentialFlows, CredentialSignIns, OAUTH_CALLBACK_PATH } from "@earendil-works/pi-roam/v1/server/auth";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	owner as machineOwner,
	person,
	refused,
	type TestServer,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import {
	ORGANIZATION,
	ORGANIZATION_NAME,
	PRINCIPAL,
	type StandInRadius,
	signInRadius,
	startOAuthRadius,
	USER,
	USER_CODE,
	vaultSeeded,
} from "../../../test/radius-stand-in.ts";
import { onlyBuiltIns } from "../../../test/support.ts";
import { kindE2E } from "../../../test/things/kind-e2e.ts";
import { eventually } from "../../../test/until.ts";
import { RadiusAccess, type RadiusAccessValue } from "../contract.server.ts";
import { type AccountState, RadiusAccount, RadiusModels } from "../contract.ts";
import { RadiusCredential } from "../credential.ts";
import { LOGIN_FLOW } from "../own.ts";
import { MODELS_KEY } from "../provider-sync.ts";
import { RADIUS_BUILT_INS } from "./radius-world.ts";

let radius: StandInRadius;
let t: TestServer;
/** A person's principal. */
type Person = Extract<PiRoamPrincipal, { kind: "person" }>;

let owner: Person;
let pi: WorkspaceId;

/** Starts the stand-in Radius and a Pi that uses it. */
async function start(...beside: string[]): Promise<void> {
	radius = await startOAuthRadius();
	process.env.PI_ROAM_RADIUS_GATEWAY = radius.gateway;
	t = await testServer({ leaveOut: onlyBuiltIns(...RADIUS_BUILT_INS, ...beside) }, context);
	owner = await machineOwner(t, context);
	pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	await vaultSeeded(t.host, context);
}

/** Closes what `start` started, then asserts the server reported no errors. */
async function close(): Promise<void> {
	// The case's own: what closing the server reports is not.
	const errors = [...(t?.errors ?? [])];
	await t?.close(context);
	await radius?.close();
	delete process.env.PI_ROAM_RADIUS_GATEWAY;
	assert.deepEqual(errors, []);
}

/** The Radius thing as a Manage holder holds it. */
type Managed = WithTicks<typeof RadiusAccount.contract, ["manage"]>;

/** Runs `fn` with the Radius thing held as `principal` (the owner by default). */
function asManager<T>(
	fn: (account: Managed, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	principal: PiRoamPrincipal = owner,
) {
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
async function oneOf(kind: KindName, ctx: Ctx<PiRoamPrincipal>): Promise<ThingId> {
	return until((await ctx.get(OneThing, { kind })).thing, (thing) => thing !== "", within(`the one ${kind}`, ctx));
}

/** pi-ai's Radius flow's way by device code, which the start answers its choice of way with. */
const BY_DEVICE_CODE = { kind: "option", option: "device-code" } as const;

/**
 * Finishes `flow` by device code (approved at once: the start answers pi-ai's choice of way, so nothing is asked), or
 * by API key for a Radius login (its key asked and answered).
 */
function finishedSignIn(method: "oauth" | "api_key", who: Person = owner, flow = LOGIN_FLOW): Promise<AttemptId> {
	return t.host.root(
		async (ctx) => {
			const signIns = await ctx.get(CredentialSignIns, { person: who.person });
			const way = method === "oauth" ? BY_DEVICE_CODE : undefined;
			const attempt = await signIns.start({ flow, method, way }, ctx);
			if (method === "api_key") {
				const asked = await until(
					signIns.attempt,
					(now) => now?.status === "working" && now.prompt !== null,
					within("the sign-in's question", ctx),
				);
				const prompt = asked?.status === "working" ? asked.prompt : null;
				await signIns.answer({ prompt: prompt!.prompt, value: "radius-key" }, ctx);
			}
			await until(signIns.attempt, (now) => now?.status === "done", within("the sign-in done", ctx));
			return attempt;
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

/** A refusal whose message is `key`. */
function saying(key: string) {
	return (error: { details?: { message?: { key?: string } } }) => error.details?.message?.key === key;
}

/** pi-ai's Radius model provider kind: a Radius login, with a sign-in of its own. */
const RadiusLogin = builtInKindOf("radius")!;

describe("the Pi's Radius sign-in's flow and Manage", () => {
	// Sessions contributes to files (`PlaceFolders`): a real Pi always has files with sessions.
	before(() => start("sessions", "files"));
	after(close);
	afterEach(() => {
		assert.deepEqual(t.errors, [], "the case's own errors");
	});

	it("registers its own OAuth flow apart from a Radius login's", async () => {
		assert.equal(LOGIN_FLOW, flowOf(RadiusAccount));
		const flows = (await t.host.registry(CredentialFlows, context)).value;
		assert.deepEqual(
			flows.get(LOGIN_FLOW)?.value.methods.map(({ method }) => method),
			["oauth"],
			"Global Radius offers only OAuth",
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
});

describe("the Pi's sign-in to Radius", () => {
	beforeEach(() => start());
	afterEach(close);

	it("signs in and gives RadiusAccess its verified token without making a model provider", async () => {
		assert.equal((await t.host.registry(RadiusAccess, context)).value, undefined);
		assert.deepEqual(await accountUntil(() => true, "the sign-in"), { status: "signedOut" });
		await asManager((account, ctx) => account.setModels({ on: false }, ctx));
		const access = await signIn();
		const shown = await accountUntil((now) => now.status === "signedIn", "signed in");
		assert.deepEqual(shown, {
			status: "signedIn",
			gateway: radius.gateway,
			organization: ORGANIZATION_NAME,
			user: USER,
		});
		assert.equal(access.gateway, radius.gateway);
		assert.equal(access.organization, ORGANIZATION);
		assert.equal(access.principal, PRINCIPAL);
		assert.equal(await access.token(context), "access-1");
		const store = await thingsStore(t.host, context);
		const places = await store.placesIn(pi, context);
		assert.ok(!places.some((place) => place.kind === RadiusModels.name), "no model provider made");
	});

	it("names nobody where Radius has no name for its member, never showing the user's id", async () => {
		radius.oauth.user = "";
		await signIn();
		const shown = await accountUntil((now) => now.status === "signedIn", "signed in");
		assert.deepEqual(shown, {
			status: "signedIn",
			gateway: radius.gateway,
			organization: ORGANIZATION_NAME,
			user: null,
		});
	});

	it("names a sign-in that names nobody (as one from before names were looked up) with its next verified bearer", async () => {
		radius.oauth.user = "";
		// Access tokens that expire at once: every token asked for is a new bearer, verified again.
		radius.oauth.expiresIn = 0;
		const access = await signIn();
		await accountUntil((now) => now.status === "signedIn" && now.user === null, "signed in, unnamed");
		radius.oauth.user = USER;
		await access.token(context);
		const shown = await accountUntil((now) => now.status === "signedIn" && now.user !== null, "named");
		assert.equal(shown.status === "signedIn" && shown.user, USER);
	});

	for (const method of ["oauth", "api_key"] as const) {
		it(`refuses a Radius login's ${method} sign-in and leaves it for the login`, async () => {
			const attempt = await finishedSignIn(method, owner, flowOf(RadiusLogin));
			await refused(
				asManager((account, ctx) => account.signIn({ attempt }, ctx)),
				"invalid",
				"apiKey",
			);
			await t.host.root(async (ctx) => {
				const by = { kind: "person", person: owner.person } as const;
				const { thing } = await makeThing(
					await ctx.get(Things, {}),
					RadiusLogin,
					{ workspace: pi, name: "Personal Radius", by, input: { attempt } },
					ctx,
				);
				const provider = await ctx.get(RadiusLogin.contract, { workspace: pi, thing });
				assert.equal(provider.info.value.method, method, "the login's attempt is still usable");
			}, context);
			assert.deepEqual(await accountUntil(() => true, "the sign-in"), { status: "signedOut" });
		});
	}

	it("does not replace the current sign-in with one whose bearer Radius refused", async () => {
		const access = await signIn();
		const attempt = await finishedSignIn("oauth");
		radius.oauth.valid.delete("access-2");
		await assert.rejects(
			asManager((account, ctx) => account.signIn({ attempt }, ctx)),
			saying("sessionEnded"),
		);
		assert.equal(await access.token(context), "access-1", "the old credential remains selected");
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

	it("signs out: RadiusAccess goes, its tokens are refused and the sign-in stays gone across a restart", async () => {
		const access = await signIn();
		await asManager((account, ctx) => account.signOut({}, ctx));
		const out = await accountUntil((now) => now.status === "signedOut", "signed out");
		assert.deepEqual(out, { status: "signedOut" });
		await accessUntil((value) => value === undefined, "the access gone");
		await assert.rejects(access.token(context), saying("notSignedIn"));
		t = await t.restart(context);
		owner = await machineOwner(t, context);
		assert.deepEqual(await accountUntil(() => true, "the sign-in after the restart"), out);
		assert.equal((await t.host.registry(RadiusAccess, context)).value, undefined);
	});

	it("gives a new access for a new sign-in, whose tokens the old access no longer gets", async () => {
		const first = await signIn();
		const attempt = await finishedSignIn("oauth");
		await asManager((account, ctx) => account.signIn({ attempt }, ctx));
		const second = await accessUntil((value) => value !== undefined && value !== first, "the new access");
		assert.equal(await second?.token(context), "access-2");
		await assert.rejects(first.token(context), saying("notSignedIn"), "the old access's tokens are refused");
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
		assert.deepEqual(shown, {
			status: "signInAgain",
			why: "sessionEnded",
			gateway: radius.gateway,
			organization: ORGANIZATION_NAME,
			user: USER,
		});
	});

	for (const field of ["principal", "organization"] as const) {
		it(`refuses a refreshed bearer for another ${field} until a fresh sign-in`, async () => {
			radius.oauth.expiresIn = 0;
			const access = await signIn();
			radius.oauth[field] = "other";
			await assert.rejects(access.token(context), saying("otherAccount"), "refused for another account");
			const again = await accountUntil((now) => now.status === "signInAgain", "to sign in again");
			assert.deepEqual(again, {
				status: "signInAgain",
				why: "otherAccount",
				gateway: radius.gateway,
				organization: ORGANIZATION_NAME,
				user: USER,
			});
			await accessUntil((value) => value === undefined, "the access gone");
			radius.oauth.expiresIn = 3600;
			const next = await signIn();
			assert.equal(next[field], "other");
		});
	}

	it("asks for a sign-in again after Radius changed for this Pi (another gateway), refusing the account as it is", async () => {
		await signIn();
		const other = await startOAuthRadius();
		try {
			process.env.PI_ROAM_RADIUS_GATEWAY = other.gateway;
			t = await t.restart(context);
			owner = await machineOwner(t, context);
			const again = await accountUntil((now) => now.status === "signInAgain", "to sign in again");
			assert.equal(again.status === "signInAgain" && again.why, "otherGateway");
			assert.equal(again.status === "signInAgain" && again.gateway, radius.gateway);
			assert.equal((await t.host.registry(RadiusAccess, context)).value, undefined, "no access");
			assert.deepEqual([other.oauth.contexts(), other.oauth.refreshes()], [0, 0], "nothing sent to the new gateway");
		} finally {
			await other.close();
		}
	});

	it("refuses a finished sign-in issued by another gateway without sending it anything", async () => {
		const other = await startOAuthRadius();
		try {
			// Pi pins the destination at startup. pi-ai reads the environment again at login and at adoption.
			for (const atAdoption of [radius.gateway, other.gateway]) {
				process.env.PI_ROAM_RADIUS_GATEWAY = other.gateway;
				const attempt = await finishedSignIn("oauth");
				process.env.PI_ROAM_RADIUS_GATEWAY = atAdoption;
				await assert.rejects(
					asManager((account, ctx) => account.signIn({ attempt }, ctx)),
					saying("accountFailed"),
				);
			}
			assert.ok(other.oauth.valid.has("access-2"), "the other gateway issued both credentials");
			assert.deepEqual(await accountUntil(() => true, "the sign-in"), { status: "signedOut" });
			assert.deepEqual(
				[radius.oauth.contexts(), radius.oauth.refreshes()],
				[0, 0],
				"nothing sent to this Pi's gateway",
			);
		} finally {
			process.env.PI_ROAM_RADIUS_GATEWAY = radius.gateway;
			await other.close();
		}
	});

	it("does not commit a sign-in whose identity check finished after sign-out", async () => {
		const attempt = await finishedSignIn("oauth");
		const held = Promise.withResolvers<void>();
		radius.oauth.holdContext = held.promise;
		const signingIn = asManager((account, ctx) => account.signIn({ attempt }, ctx));
		try {
			await eventually(
				async () => radius.oauth.contexts(),
				(count) => count > 0,
			);
			await asManager((account, ctx) => account.signOut({}, ctx));
		} finally {
			held.resolve();
		}
		await signingIn;
		assert.deepEqual(
			await accountUntil(() => true, "the sign-in"),
			{ status: "signedOut" },
			"a late sign-in cannot undo sign-out",
		);
		assert.equal((await t.host.registry(RadiusAccess, context)).value, undefined);
	});

	it("signs the Pi in once when two pages hand over one finished sign-in at once, and once more it is a no-op", async () => {
		const attempt = await finishedSignIn("oauth");
		const handOver = () => asManager((account, ctx) => account.signIn({ attempt }, ctx));
		const outcomes = await Promise.allSettled([handOver(), handOver()]);
		assert.deepEqual(
			outcomes.map(({ status }) => status),
			["fulfilled", "fulfilled"],
			"both pages' hand-overs sign the Pi in",
		);
		assert.equal(radius.oauth.contexts(), 1, "one identity check");
		await accountUntil((now) => now.status === "signedIn", "signed in");
		await handOver();
		const access = await accessUntil((value) => value !== undefined, "the access");
		assert.equal(await access?.token(context), "access-1");
	});

	it("lets a page's hand-over coming while another page's checks the identity wait for it, and signs the Pi in", async () => {
		const attempt = await finishedSignIn("oauth");
		const held = Promise.withResolvers<void>();
		radius.oauth.holdContext = held.promise;
		const handOver = () => asManager((account, ctx) => account.signIn({ attempt }, ctx));
		const first = handOver();
		let second: Promise<unknown> | undefined;
		try {
			await eventually(
				async () => radius.oauth.contexts(),
				(count) => count > 0,
			);
			second = handOver();
		} finally {
			held.resolve();
		}
		await Promise.all([first, second]);
		const shown = await accountUntil((now) => now.status === "signedIn", "signed in");
		assert.equal(shown.status === "signedIn" && shown.user, USER);
		assert.notEqual((await t.host.registry(RadiusAccess, context)).value, undefined);
	});

	it("says a cancelled sign-in has ended, not that an API key can't be used", async () => {
		const attempt = await finishedSignIn("oauth");
		await t.host.root(
			async (ctx) => (await ctx.get(CredentialSignIns, { person: owner.person })).cancel({ attempt }, ctx),
			context,
			{ principal: owner },
		);
		await refused(
			asManager((account, ctx) => account.signIn({ attempt }, ctx)),
			"invalid",
			"signInEnded",
		);
		assert.deepEqual(await accountUntil(() => true, "the sign-in"), { status: "signedOut" });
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

	// ERNDL-1809: a sign-out wins over a refresh under way, whose bearer is never answered.
	it("refuses a token whose refresh was under way when the Pi signed out, and stays signed out", async () => {
		radius.oauth.expiresIn = 0;
		const access = await signIn();
		let release = () => {};
		radius.oauth.holdRefresh = new Promise<void>((resolve) => {
			release = resolve;
		});
		const before = radius.oauth.refreshes();
		const asked = access.token(context).then(
			() => "answered",
			(error: { details?: { message?: { key?: string } } }) => error.details?.message?.key,
		);
		await eventually(
			async () => radius.oauth.refreshes(),
			(now) => now > before,
		);
		await asManager((account, ctx) => account.signOut({}, ctx));
		release();
		assert.notEqual(await asked, "answered", "the refreshed bearer is refused once signed out");
		assert.deepEqual(await accountUntil(() => true, "the sign-in"), { status: "signedOut" });
		const credential = await t.host.get(RadiusCredential, {}, context);
		assert.equal(credential.current.value, null, "no credential selected again");
	});

	it("shares one refresh across Radius's models and concurrent RadiusAccess requests", async () => {
		radius.oauth.expiresIn = 0;
		// These are the only consumers: the machines' sync would ask for a token too.
		await asManager((account, ctx) => account.setSync({ on: false }, ctx));
		const access = await signIn();
		await asManager((account, ctx) => account.setModels({ on: true }, ctx));
		await t.host.root(async (ctx) => {
			const thing = thingIdFor(pi, RadiusModels, MODELS_KEY);
			const models = await ctx.get(RadiusModels.contract, { workspace: pi, thing });
			const before = radius.oauth.refreshes();
			const [auth, first, second] = await Promise.all([
				models.authorize!({}, ctx),
				access.token(ctx),
				access.token(ctx),
			]);
			assert.equal(radius.oauth.refreshes(), before + 1, "one refresh for every caller asking meanwhile");
			assert.equal(auth.auth.apiKey, first, "the provider receives the same verified token");
			assert.equal(second, first);
		}, context);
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
		const run = async (name: string) => signInOf(await commands.get(name)!.run(context));
		assert.deepEqual(await run("radius-status"), { status: "signedOut", problem: null });
		const started = await run("radius-login");
		assert.equal(started.status, "signingIn");
		assert.equal(started.way, "code");
		assert.equal(started.code, USER_CODE);
		radius.oauth.approve();
		await eventually(
			async () => (await run("radius-status")).status,
			(status) => status === "signedIn",
		);
		assert.deepEqual(await run("radius-logout"), { status: "signedOut", problem: null });
		assert.deepEqual(await accountUntil(() => true, "the sign-in"), { status: "signedOut" });
	});
});

describe("the commands' sign-in", () => {
	beforeEach(() => start());
	afterEach(close);

	/** Runs the owner's command `name` with `args`: its answer's sign-in. */
	const run = async (name: string, args?: JsonValue) =>
		signInOf(await (await t.host.registry(ServerCommands, context)).value.get(name)!.run(context, args));

	it("signs in by the browser: Radius sends it back to the Pi's own callback, which finishes the sign-in", async () => {
		const callback = `http://127.0.0.1:${t.port}${OAUTH_CALLBACK_PATH}`;
		const started = await run("radius-login", { way: "browser" });
		assert.equal(started.status, "signingIn");
		assert.equal(started.way, "browser");
		const authorize = new URL(started.url ?? "");
		assert.equal(authorize.searchParams.get("redirect_uri"), callback);
		assert.deepEqual(await run("radius-status"), started, "the status shows the browser way under way");

		// The system browser at Radius's page, sent back to the Pi with the code.
		const approved = await fetch(authorize, { redirect: "manual" });
		assert.equal(approved.status, 302);
		const back = new URL(approved.headers.get("location") ?? "");
		assert.equal(`${back.origin}${back.pathname}`, callback);
		const page = await fetch(back);
		assert.equal(page.status, 200);
		assert.match(await page.text(), /Pi received the reply/);

		await eventually(
			async () => (await run("radius-status")).status,
			(status) => status === "signedIn",
		);
		const access = await accessUntil((value) => value !== undefined, "the access");
		assert.equal(await access?.token(context), "access-1");
		assert.deepEqual(radius.oauth.redirects, [callback]);
	});

	it("signs in once when a page hands over the commands' browser sign-in too", async () => {
		const started = await run("radius-login", { way: "browser" });
		const approved = await fetch(new URL(started.url ?? ""), { redirect: "manual" });
		await (await fetch(approved.headers.get("location") ?? "")).text();
		// The owner's page shows the attempt done, and hands it over as the command does.
		const done = await t.host.root(async (ctx) => {
			const signIns = await ctx.get(CredentialSignIns, { person: owner.person });
			return until(signIns.attempt, (now) => now?.status === "done", within("the attempt done", ctx));
		}, context);
		await asManager((account, ctx) => account.signIn({ attempt: done!.attempt }, ctx));
		await accountUntil((now) => now.status === "signedIn", "signed in");
		assert.equal(radius.oauth.contexts(), 1, "one identity check");
	});

	it("refuses arguments other than none, the browser way or a device code's under an id, starting nothing", async () => {
		const wrong: readonly JsonValue[] = [
			null,
			{},
			"browser",
			{ way: "code" },
			{ way: "browser", also: 1 },
			{ remote: true },
		];
		for (const args of wrong) {
			await refused(run("radius-login", args), "invalid");
		}
		assert.deepEqual(await run("radius-status"), { status: "signedOut", problem: null });
	});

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
		} finally {
			process.off("unhandledRejection", keep);
		}
		assert.deepEqual(unhandled, []);
		assert.deepEqual(await run("radius-status"), { status: "signedOut", problem: null });
	});

	it("a sign-in on the page ends the commands' sign-in under way", async () => {
		const attempt = await finishedSignIn("oauth");
		radius.oauth.approveAtOnce = false;
		assert.equal((await run("radius-login")).status, "signingIn");
		await asManager((account, ctx) => account.signIn({ attempt }, ctx));
		assert.equal((await run("radius-status")).status, "signedIn", "the commands' sign-in ended");
		const access = await accessUntil((value) => value !== undefined, "the page's access");
		assert.equal(await access?.token(context), "access-1");
	});

	it("a page sign-in wins while the commands' sign-in checks its identity", async () => {
		const attempt = await finishedSignIn("oauth");
		radius.oauth.user = "other@example.com";
		const held = Promise.withResolvers<void>();
		radius.oauth.holdContext = held.promise;
		try {
			await run("radius-login");
			await eventually(
				async () => radius.oauth.contexts(),
				(count) => count > 0,
			);
			await asManager((account, ctx) => account.signIn({ attempt }, ctx));
		} finally {
			held.resolve();
		}
		assert.equal((await run("radius-status")).status, "signedIn");
		const shown = await accountUntil((now) => now.status === "signedIn", "signed in");
		assert.equal(shown.status === "signedIn" && shown.user, USER, "the owner's choice stands");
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
	// The case's own Pi is the reload's (kindE2E): only the stand-in Radius it signs in to.
	beforeEach(async () => {
		radius = await startOAuthRadius();
		process.env.PI_ROAM_RADIUS_GATEWAY = radius.gateway;
	});

	afterEach(async () => {
		await radius?.close();
		delete process.env.PI_ROAM_RADIUS_GATEWAY;
	});

	it("keeps the sign-in and its access", async () => {
		const e = await kindE2E(["radius"], context, [], {
			leaveOut: onlyBuiltIns(...RADIUS_BUILT_INS),
			bases: "installed",
		});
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

/**
 * A sign-in command's `answer` without what it names beside the sign-in (`commands.test.ts` and `remote.test.ts` check
 * those).
 */
function signInOf(answer: unknown): { status: string; way?: string; code?: string; url?: string; problem?: unknown } {
	const {
		server: _server,
		name: _name,
		settings: _settings,
		signedIn: _signedIn,
		attempt: _attempt,
		remote: _remote,
		...signIn
	} = answer as {
		status: string;
		server: unknown;
		name: unknown;
		settings: unknown;
		signedIn: unknown;
		attempt: unknown;
		remote: unknown;
	};
	return signIn;
}
