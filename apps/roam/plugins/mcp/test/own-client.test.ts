// An MCP server signed in to with the person's own OAuth client (`McpOAuthClient`), in the sign-in tests' world,
// against a fake server that registers no client dynamically (`oauth-server.ts`' `app`). A public client signs in with
// PKCE alone; one with a secret authenticates with it at the exchange and at every refresh, the secret being the one
// kept now; both return to loopback, on the return port when one is set (in use: said so). The secret and the sign-in
// are for one address and client ID: another one, or none, drops both from Secrets, another port neither, and a secret
// or a finished sign-in given for an earlier one is refused. Only people with Edit set the secret, nobody reads it: no
// state, problem or attempt holds it, also where the server repeats it. A make takes it by the handle its person
// staged, once, nobody else's. A service of `services.ts`, the fake standing for Slack: asked for its own scopes
// alone. A refusal for good asks for a sign-in; one that may pass is tried again.

import assert from "node:assert/strict";
import { createServer } from "node:net";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	isChordError,
	type PiRoamPrincipal,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import type { Person } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { type McpOAuthClient, type McpServerId, McpServerKind } from "../contract.ts";
import { McpSecretStaging } from "../own.ts";
import { SERVICES } from "../services.ts";
import { McpSignIns } from "../sign-ins.ts";
import { McpStore } from "../store.ts";
import { browse, type OAuthMcp, oauthMcp, type RegisteredApp } from "./oauth-server.ts";
import { is, problemKey, refusal, returning, type SignInWorld, signInWorld } from "./sign-in-world.ts";

/** The app's secret, a text no other part of a case holds. */
const SECRET = "m4rk-secret";

/** The return address of an app that takes any port. */
const ANY_PORT = "http://127.0.0.1/callback";

let w: SignInWorld;
let ann: Person;
/** The fake servers a case started. */
let fakes: OAuthMcp[];

beforeEach(async () => {
	fakes = [];
	w = await signInWorld();
	ann = await w.k.person("Ann");
});

afterEach(async () => {
	try {
		await w.close();
	} finally {
		await Promise.all(fakes.map((fake) => fake.close()));
	}
});

/** A fake server only `app` signs in to. */
async function appServer(app: Partial<RegisteredApp> = {}): Promise<OAuthMcp> {
	const fake = await oauthMcp({ app: { clientId: "app-1", redirect: ANY_PORT, ...app } });
	fakes.push(fake);
	return fake;
}

/** Makes a server at `fake` signed in to with client `oauth`, as Ann. */
const makeWith = (fake: OAuthMcp, oauth: McpOAuthClient = { clientId: "app-1" }) =>
	w.makeAs(ann, { kind: "http", url: fake.url, oauth });

/** Runs `fn` with Ann's Edit of `server`. */
function editing<T>(
	server: McpServerId,
	fn: (
		edit: NonNullable<ReturnType<typeof editOf>>,
		ctx: Parameters<Parameters<typeof w.k.holding>[3]>[1],
	) => Promise<T>,
): Promise<T> {
	return w.k.holding(ann, w.k.pi, server, (ref, ctx) => fn(editOf(ref)!, ctx));
}

/** `ref`'s Edit. */
const editOf = (ref: Parameters<Parameters<typeof w.k.holding>[3]>[0]) => withTicks(ref, "edit");

/** Keeps `secret` for `server`'s client `clientId` at `fake`, as Ann. */
const enter = (server: McpServerId, fake: OAuthMcp, secret: string | null, clientId = "app-1") =>
	editing(server, (edit, ctx) => edit.setClientSecret({ url: fake.url, clientId, secret }, ctx));

/** Signs Ann in at `server` and keeps it; answers once connected. */
async function signIn(server: McpServerId): Promise<void> {
	const attempt = await w.signedIn(ann, server);
	await editing(server, async (edit, ctx) => {
		await edit.signIn({ attempt }, ctx);
		await until(edit.status, is("connected"), within("connected", ctx));
	});
}

/** `server`'s stored document. */
async function document(server: McpServerId) {
	const store = await w.k.host.get(McpStore, {}, context);
	try {
		return (await store.servers.get(server, context))!;
	} finally {
		store.release();
	}
}

/** The client's secret Secrets keeps for `server` (`undefined`: none). */
async function keptSecret(server: McpServerId): Promise<string | undefined> {
	const { clientSecretToken: token } = await document(server);
	if (token === "") return undefined;
	const secrets = await w.k.host.get(Secrets, {}, context);
	try {
		return new TextDecoder().decode(await secrets.get({ thing: server, token }, context));
	} finally {
		secrets.release();
	}
}

/** A port of 127.0.0.1 nothing listens on now; `hold` listens on it until the answer's end. */
async function freePort(): Promise<number> {
	const { port, close } = await listening(0);
	await close();
	return port;
}

/** Listens on `port` of 127.0.0.1. */
async function listening(port: number) {
	const server = createServer();
	await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
	const at = server.address();
	assert.ok(at !== null && typeof at === "object");
	return { port: at.port, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

describe("signing in with one's own client", () => {
	it("a public client signs in with PKCE alone, registering nothing", async () => {
		const fake = await appServer();
		const server = await makeWith(fake);
		await signIn(server);
		assert.equal(fake.registrationRequests(), 0, "no dynamic registration asked");
		assert.deepEqual(fake.tokenRequests(), [{ grant: "authorization_code", client: "app-1", secret: "" }]);
	});

	it("as Pi, the same server can't be signed in to", async () => {
		const fake = await appServer();
		const server = await w.makeAs(ann, { kind: "http", url: fake.url });
		const attempt = await w.signInAs(ann, server, async () => assert.fail("no address to open"));
		assert.ok(attempt.status === "ended");
		assert.deepEqual(attempt.failure.said, {
			kind: "theirs",
			text:
				"This service only signs in apps registered beforehand. In this server's Settings, set Sign-in app to " +
				"Your own app.",
		});
	});

	it("a client with a secret authenticates with it; the kept sign-in doesn't hold it", async () => {
		const fake = await appServer({ secret: SECRET });
		const server = await makeWith(fake);
		await enter(server, fake, SECRET);
		await signIn(server);
		assert.deepEqual(fake.tokenRequests(), [{ grant: "authorization_code", client: "app-1", secret: SECRET }]);
		assert.doesNotMatch(JSON.stringify((await w.stored(server)).state), /m4rk/);
		assert.doesNotMatch(JSON.stringify(await document(server)), /m4rk/, "the store holds its token only");
	});

	it("without the secret its app needs, the sign-in ends saying what to check", async () => {
		const fake = await appServer({ secret: SECRET });
		const server = await makeWith(fake);
		const attempt = await w.signInAs(ann, server, returning);
		assert.ok(attempt.status === "ended");
		assert.match(JSON.stringify(attempt.failure.said), /invalid_client.*Check the client ID, the client secret/);
	});

	it("returns to its port, and says so when that port is in use", async () => {
		const port = await freePort();
		const redirect = `http://127.0.0.1:${port}/callback`;
		const fake = await appServer({ redirect });
		const server = await makeWith(fake, { clientId: "app-1", callbackPort: port });
		const holder = await listening(port);
		try {
			const refused = await w.signInAs(ann, server, async () => assert.fail("no address to open"));
			assert.ok(refused.status === "ended");
			assert.deepEqual(refused.failure.said, {
				kind: "theirs",
				text:
					`Port ${port}, this server's return port, is in use on Pi's machine: by another program, or by someone ` +
					"else signing in here. Close it or wait until they are done, then sign in again.",
			});
		} finally {
			await holder.close();
		}
		await signIn(server);
		assert.deepEqual(fake.redirects(), [redirect], "the address registered with the app, exactly");
	});

	it("stops when the client ID changes while the person is at the service", async () => {
		const fake = await appServer();
		const server = await makeWith(fake);
		const attempt = await w.signInAs(ann, server, async (authorization) => {
			await editing(server, (edit, ctx) =>
				edit.setTransport({ transport: { kind: "http", url: fake.url, oauth: { clientId: "app-2" } } }, ctx),
			);
			// Too late, whether Pi still listens or not.
			await browse(authorization)
				.then((back) => fetch(back))
				.catch(() => undefined);
		});
		assert.ok(attempt.status === "ended");
		assert.match(JSON.stringify(attempt.failure.said), /The server changed/);
	});
});

describe("refreshing with one's own client", () => {
	/** Lets the access token run out: the refresh it asks for comes with client `app-1` and `secret`, and connects again. */
	async function refreshed(server: McpServerId, fake: OAuthMcp, secret: string): Promise<void> {
		const before = fake.tokenRequests().length;
		await editing(server, async (edit, ctx) => {
			await until(edit.status, is("connected"), within("connected", ctx));
			fake.expire();
			await edit.reconnect(ctx);
			// The request, not its grant: a refresh sent with something else fails here, not at the case's timeout.
			await eventually(
				() => fake.tokenRequests().length,
				(count) => count > before,
			);
			assert.deepEqual(fake.tokenRequests().at(-1), { grant: "refresh_token", client: "app-1", secret });
			await until(edit.status, is("connected"), within("connected again", ctx));
		});
	}

	it("uses the client and the secret it signed in with", async () => {
		const fake = await appServer({ secret: SECRET });
		const server = await makeWith(fake);
		await enter(server, fake, SECRET);
		await signIn(server);
		await refreshed(server, fake, SECRET);
	});

	it("uses the app's new secret once one is entered, the sign-in kept", async () => {
		const fake = await appServer({ secret: SECRET });
		const server = await makeWith(fake);
		await enter(server, fake, SECRET);
		await signIn(server);
		const { token } = await w.stored(server);
		fake.rotateSecret("m4rk-next");
		await enter(server, fake, "m4rk-next");
		assert.equal((await w.stored(server)).token, token, "the sign-in stays");
		await refreshed(server, fake, "m4rk-next");
		assert.equal((await w.bound(server)).length, 2, "the replaced secret left Secrets");
	});

	it("a public client refreshes with no secret", async () => {
		const fake = await appServer();
		const server = await makeWith(fake);
		await signIn(server);
		await refreshed(server, fake, "");
	});

	it("a wrong secret keeps the sign-in: said so, not tried again, and the right one connects without signing in", async () => {
		const fake = await appServer({ secret: SECRET });
		const server = await makeWith(fake);
		await enter(server, fake, SECRET);
		await signIn(server);
		const { token } = await w.stored(server);
		await editing(server, async (edit, ctx) => {
			fake.expire();
			await enter(server, fake, "m4rk-mistyped");
			const refused = await until(edit.status, is("signIn"), within("the refusal", ctx));
			assert.equal(problemKey(refused), "clientRefused");
			assert.doesNotMatch(JSON.stringify(refused), /m4rk/);
			const { length } = fake.tokenRequests();
			assert.equal((await w.stored(server)).token, token, "the sign-in is kept");
			await enter(server, fake, SECRET);
			await until(edit.status, is("connected"), within("connected with the right secret", ctx));
			assert.deepEqual(
				fake.tokenRequests().slice(length),
				[{ grant: "refresh_token", client: "app-1", secret: SECRET }],
				"one refresh, no sign-in",
			);
		});
	});

	it("a refusal no retry changes waits for a sign-in, asked once; one that may pass is tried again", async () => {
		const fake = await appServer();
		const server = await makeWith(fake);
		await signIn(server);
		await editing(server, async (edit, ctx) => {
			fake.refuseRefresh("invalid_scope");
			fake.expire();
			await edit.reconnect(ctx);
			const refused = (status: Parameters<typeof problemKey>[0]) =>
				status.kind === "failed" || status.kind === "signIn";
			const over = await until(edit.status, refused, within("the refusal", ctx));
			assert.deepEqual([over.kind, problemKey(over)], ["signIn", "signInAgainNeeded"]);
			fake.refuseRefresh("temporarily_unavailable");
			await edit.reconnect(ctx);
			await until(edit.status, is("failed"), within("the passing failure", ctx));
		});
	});

	it("a refresh answered with HTTP 429 or 503 is tried again, whatever its code: the sign-in stays and connects", async () => {
		const fake = await appServer();
		const server = await makeWith(fake);
		await signIn(server);
		await editing(server, async (edit, ctx) => {
			for (const [status, code] of [
				[429, "rate_limited"],
				[503, "server_error"],
				[503, "invalid_client"],
			] as const) {
				fake.refuseRefresh(code, status);
				fake.expire();
				await edit.reconnect(ctx);
				const settled = await until(
					edit.status,
					({ kind }) => kind === "failed" || kind === "signIn",
					within("the failure", ctx),
				);
				assert.equal(settled.kind, "failed", `${status} ${code}`);
				fake.allowRefresh();
				await edit.reconnect(ctx);
				await until(edit.status, is("connected"), within("connected again", ctx));
			}
		});
		assert.equal(fake.exchanges(), 1, "signed in once");
	});

	it("shows none of what a refused refresh repeats", async () => {
		const fake = await appServer({ secret: SECRET });
		const server = await makeWith(fake);
		await enter(server, fake, SECRET);
		await signIn(server);
		fake.leakRefresh();
		fake.expire();
		await editing(server, async (edit, ctx) => {
			await edit.reconnect(ctx);
			const failed = await until(edit.status, is("signIn"), within("the refusal", ctx));
			assert.equal(problemKey(failed), "signInAgainNeeded");
			assert.match(JSON.stringify(failed), /invalid_request/);
			assert.doesNotMatch(JSON.stringify(failed), /m4rk|refresh-1/);
		});
	});

	it("tells an agent whose call met such a refusal its code alone", async () => {
		const fake = await appServer({ secret: SECRET });
		const server = await makeWith(fake);
		await enter(server, fake, SECRET);
		await signIn(server);
		const session = ids.session("s1");
		const here = await w.k.workspace(session);
		await w.k.holding({ kind: "worker", session }, here, server, async (ref, ctx) => {
			const use = withTicks(ref, "use")!;
			await until(use.status, is("connected"), within("connected", ctx));
			fake.leakRefresh();
			fake.expire();
			const error = await use.call({ tool: "echo", arguments: { text: "x" } }, ctx).then(
				() => assert.fail("a call with no valid token was answered"),
				(refused: unknown) => refused as Error,
			);
			assert.doesNotMatch(`${error.message} ${error.stack} ${JSON.stringify(error)}`, /m4rk|refresh-1/);
		});
	});
});

describe("what the sign-in and the secret are for", () => {
	/** A server at a fake of its own, signed in to with its secret. */
	async function signedInServer() {
		const fake = await appServer({ secret: SECRET });
		const server = await makeWith(fake);
		await enter(server, fake, SECRET);
		await signIn(server);
		assert.equal((await w.bound(server)).length, 2, "a sign-in and a secret kept");
		return { fake, server };
	}

	for (const [change, transport] of [
		["another client ID", (url: string) => ({ kind: "http" as const, url, oauth: { clientId: "app-2" } })],
		["no client of one's own", (url: string) => ({ kind: "http" as const, url })],
		["another address", (url: string) => ({ kind: "http" as const, url: `${url}/b`, oauth: { clientId: "app-1" } })],
		["a program", () => ({ kind: "stdio" as const, command: process.execPath, args: ["-e", ""] })],
	] as const) {
		it(`${change} drops both, out of Secrets too`, async () => {
			const { fake, server } = await signedInServer();
			await editing(server, (edit, ctx) => edit.setTransport({ transport: transport(fake.url) }, ctx));
			const { token, clientSecretToken } = await document(server);
			assert.deepEqual([token, clientSecretToken], ["", ""]);
			assert.deepEqual(await w.bound(server), [], "nothing left in Secrets");
		});
	}

	it("another return port keeps both", async () => {
		const { fake, server } = await signedInServer();
		const before = await document(server);
		const oauth = { clientId: "app-1", callbackPort: await freePort() };
		await editing(server, (edit, ctx) =>
			edit.setTransport({ transport: { kind: "http", url: fake.url, oauth } }, ctx),
		);
		const after = await document(server);
		assert.deepEqual([after.token, after.clientSecretToken], [before.token, before.clientSecretToken]);
		assert.deepEqual(after.transport, { kind: "http", url: fake.url, oauth });
	});

	it("both stay across a reload", async () => {
		const { server } = await signedInServer();
		await w.k.reload();
		(await w.k.host.get(McpSignIns, {}, context)).release();
		assert.equal((await w.bound(server)).length, 2);
		assert.equal(await keptSecret(server), SECRET);
	});

	it("refuses a secret entered for an address or a client ID the server no longer has, keeping nothing", async () => {
		const fake = await appServer();
		const server = await makeWith(fake);
		assert.equal(await refusal(enter(server, fake, SECRET, "app-0")), "clientChanged");
		const elsewhere = await appServer();
		assert.equal(await refusal(enter(server, elsewhere, SECRET)), "clientChanged");
		assert.deepEqual(await w.bound(server), []);
	});

	it("refuses a sign-in finished with an earlier client ID", async () => {
		const fake = await appServer();
		const server = await makeWith(fake);
		const attempt = await w.signedIn(ann, server);
		await editing(server, async (edit, ctx) => {
			await edit.setTransport({ transport: { kind: "http", url: fake.url, oauth: { clientId: "app-2" } } }, ctx);
			assert.equal(await refusal(edit.signIn({ attempt }, ctx)), "addressChanged");
		});
		assert.deepEqual(await w.bound(server), []);
	});

	it("a holder of version 1, which sees no client, can't write its transport back; one signed in to as Pi it can", async () => {
		const { fake, server } = await signedInServer();
		const before = await document(server);
		const asPi = await w.makeAs(ann, { kind: "http", url: fake.url });
		const moved = { kind: "http", url: `${fake.url}/b` } as const;
		await w.k.host.root(
			async (ctx) => {
				const old = async (thing: McpServerId) =>
					withTicks(
						// Version 1's members are the kind's, its transport without the client.
						await ctx.get(McpServerKind.info.versions[0]!.contract as typeof McpServerKind.contract, {
							workspace: w.k.pi,
							thing,
						}),
						"configure",
					)!;
				const own = await old(server);
				const seen = own.transport.value;
				assert.deepEqual(seen, { kind: "http", url: fake.url }, "no client shown");
				await assert.rejects(own.setTransport({ transport: { kind: "http", url: fake.url } }, ctx), {
					code: "invalid",
				});
				await (await old(asPi)).setTransport({ transport: moved }, ctx);
			},
			context,
			{ principal: ann },
		);
		assert.deepEqual(await document(server), before, "client, secret and sign-in stay");
		assert.deepEqual((await document(asPi)).transport, moved);
	});

	it("takes the secret out", async () => {
		const { fake, server } = await signedInServer();
		await enter(server, fake, null);
		assert.equal((await document(server)).clientSecretToken, "");
		assert.equal((await w.bound(server)).length, 1, "the sign-in alone is left");
	});
});

describe("who sets the secret, and what shows of it", () => {
	it("people with Edit set it; nobody reads it, only whether it is set", async () => {
		const fake = await appServer({ secret: SECRET });
		const server = await makeWith(fake);
		await enter(server, fake, SECRET);
		await editing(server, async (edit, ctx) => {
			await until(edit.clientSecretSet, (set) => set, within("the secret set", ctx));
			await until(edit.status, (status) => status.kind !== "connecting", within("the first connect", ctx));
			const members = [edit.transport, edit.status, edit.tools, edit.source, edit.alias, edit.instructions];
			assert.doesNotMatch(JSON.stringify(members.map((member) => member?.value)), /m4rk/);
		});
		const agent: PiRoamPrincipal = { kind: "worker", session: ids.session("s1") };
		await w.k.role(w.k.pi, w.k.pi, { kind: "agent", session: ids.session("s1") }, "admin");
		const here = await w.k.workspace(ids.session("s1"));
		const given = await w.k.granted(agent, here, server);
		assert.ok(given.includes("setTransport"), "an agent at Admin configures it");
		for (const member of ["setClientSecret", "clientSecretSet", "startSignIn"])
			assert.ok(!given.includes(member as never), `no ${member} for an agent`);
	});

	it("a refused secret isn't repeated", async () => {
		const fake = await appServer();
		const server = await makeWith(fake);
		const error = await enter(server, fake, "m4rk with spaces").then(
			() => assert.fail("a secret with spaces was taken"),
			(refused: unknown) => refused,
		);
		assert.ok(isChordError(error));
		assert.doesNotMatch(`${error.message} ${JSON.stringify(error.details)} ${error.stack}`, /m4rk/);
	});
});

describe("a make with the secret", () => {
	/** `person`'s staging of `secret` for form `form`: its handle. */
	const stage = (person: Person, secret: string, form = "form-1") =>
		w.k.host.root(
			async (ctx) => (await ctx.get(McpSecretStaging, { workspace: w.k.pi })).stage({ form, secret }, ctx),
			context,
			{ principal: person },
		);

	it("takes the one its person staged, once", async () => {
		const fake = await appServer({ secret: SECRET });
		const transport = { kind: "http", url: fake.url, oauth: { clientId: "app-1" } } as const;
		const handle = await stage(ann, SECRET);
		assert.doesNotMatch(handle, /m4rk/);
		const server = await w.makeAs(ann, transport, handle);
		assert.equal(await keptSecret(server), SECRET);
		await signIn(server);
		assert.equal(await refusal(w.makeAs(ann, transport, handle)), "staleClientSecret", "a handle serves once");
	});

	it("refuses another person's, an earlier one of the form, and any for a server signed in to as Pi", async () => {
		const fake = await appServer();
		const transport = { kind: "http", url: fake.url, oauth: { clientId: "app-1" } } as const;
		const leo = await w.k.person("Leo");
		assert.equal(await refusal(w.makeAs(leo, transport, await stage(ann, SECRET))), "staleClientSecret");
		const earlier = await stage(ann, SECRET);
		const latest = await stage(ann, "m4rk-next");
		assert.equal(await refusal(w.makeAs(ann, transport, earlier)), "staleClientSecret");
		assert.equal(await refusal(w.makeAs(ann, { kind: "http", url: fake.url }, latest)), "staleClientSecret");
		assert.equal(await keptSecret(await w.makeAs(ann, transport, latest)), "m4rk-next");
	});

	it("is staged only by a person who may make servers there", async () => {
		const leo = await w.k.person("Leo");
		await w.k.role(w.k.pi, w.k.pi, { kind: "person", person: leo.person }, "viewer");
		await assert.rejects(stage(leo, SECRET), { code: "forbidden" });
		const agent = { kind: "worker", session: ids.session("s1") } as const;
		await assert.rejects(
			w.k.host.root(
				async (ctx) =>
					(await ctx.get(McpSecretStaging, { workspace: w.k.pi })).stage({ form: "f", secret: SECRET }, ctx),
				context,
				{ principal: agent },
			),
			{ code: "forbidden" },
		);
	});
});

describe("a service of `services.ts`", () => {
	/** Has `fake` stand for Slack's server: its address is Slack's until the case ends (constants in the types alone). */
	function asSlack(t: TestContext, fake: OAuthMcp): void {
		const entry = SERVICES[0] as { host: string; protocol: string };
		const { host, protocol } = entry;
		const url = new URL(fake.url);
		entry.host = url.hostname;
		entry.protocol = url.protocol;
		t.after(() => {
			entry.host = host;
			entry.protocol = protocol;
		});
	}

	/** A fake server app `app-1` signs in to as at Slack. */
	async function slackServer(): Promise<OAuthMcp> {
		const fake = await oauthMcp({ app: { clientId: "app-1", redirect: "http://localhost" } });
		fakes.push(fake);
		return fake;
	}

	it("tries again on Slack's own passing failures", async (t) => {
		const fake = await slackServer();
		asSlack(t, fake);
		const server = await makeWith(fake);
		await signIn(server);
		// Slack answers its failures with HTTP 200.
		fake.refuseRefresh("ratelimited", 200);
		fake.expire();
		await editing(server, async (edit, ctx) => {
			await edit.reconnect(ctx);
			await until(edit.status, is("failed"), within("the passing failure", ctx));
		});
	});

	it("refuses its address in clear text", async () => {
		assert.equal(await refusal(w.makeAs(ann, { kind: "http", url: "http://mcp.slack.com/mcp" })), "needsHttps");
	});

	it("a public client signs in and refreshes where only client_secret_post is advertised", async (t) => {
		const fake = await oauthMcp({
			app: { clientId: "app-1", redirect: "http://localhost" },
			authMethods: ["client_secret_post"],
		});
		fakes.push(fake);
		asSlack(t, fake);
		const server = await makeWith(fake);
		await signIn(server);
		fake.expire();
		await editing(server, async (edit, ctx) => {
			await edit.reconnect(ctx);
			await eventually(
				() => fake.tokenRequests().length,
				(count) => count === 2,
			);
			await until(edit.status, is("connected"), within("connected again", ctx));
		});
		assert.deepEqual(fake.tokenRequests(), [
			{ grant: "authorization_code", client: "app-1", secret: "" },
			{ grant: "refresh_token", client: "app-1", secret: "" },
		]);
	});

	it("its own codes say a client refused and a sign-in over, as OAuth's do", async (t) => {
		const fake = await oauthMcp({
			app: { clientId: "app-1", secret: SECRET, redirect: "http://localhost" },
			authMethods: ["client_secret_post"],
			codes: { client: "bad_client_secret", refresh: "invalid_refresh_token" },
		});
		fakes.push(fake);
		asSlack(t, fake);
		const server = await makeWith(fake);
		await enter(server, fake, SECRET);
		await signIn(server);
		await editing(server, async (edit, ctx) => {
			fake.expire();
			await enter(server, fake, "m4rk-mistyped");
			assert.equal(problemKey(await until(edit.status, is("signIn"), within("the refusal", ctx))), "clientRefused");
			fake.refuseRefresh();
			await enter(server, fake, SECRET);
			const over = await until(
				edit.status,
				(status) => status.kind === "signIn" && problemKey(status) !== "clientRefused",
				within("the sign-in over", ctx),
			);
			assert.equal(problemKey(over), "signInAgainNeeded");
		});
	});

	it("is asked for its reading scopes alone, whatever the server lists and asks for, and returns to its host", async (t) => {
		const [slack] = SERVICES;
		const writing = "chat:write search:read.public";
		const fake = await oauthMcp({
			app: { clientId: "app-1", redirect: "http://localhost" },
			scopes: { supported: [...slack.scopes, "chat:write", "files:write"], challenged: writing },
		});
		fakes.push(fake);
		asSlack(t, fake);
		await signIn(await makeWith(fake));
		assert.deepEqual(fake.scopes(), [slack.scopes.join(" ")]);
		assert.doesNotMatch(fake.scopes().join(" "), /write/);
		assert.match(fake.redirects()[0] ?? "", /^http:\/\/localhost:\d+\/callback$/);
	});

	it("another server is asked for what it asks for, as before", async () => {
		const fake = await oauthMcp({
			app: { clientId: "app-1", redirect: ANY_PORT },
			scopes: { supported: ["a", "b"], challenged: "a" },
		});
		fakes.push(fake);
		await signIn(await makeWith(fake));
		assert.deepEqual(fake.scopes(), ["a"]);
	});
});

describe("a sign-in from a browser elsewhere", () => {
	it("is finished by pasting the return address", async () => {
		const port = await freePort();
		const fake = await appServer({ redirect: `http://127.0.0.1:${port}/callback` });
		const server = await makeWith(fake, { clientId: "app-1", callbackPort: port });
		const attempt = await w.signInAs(ann, server, async (authorization, asking) => {
			assert.ok(asking.status === "working" && asking.prompt !== null);
			const sign = await w.k.host.get(CredentialSignIns, { person: ann.person }, context);
			try {
				await sign.answer({ prompt: asking.prompt.prompt, value: await browse(authorization) }, context);
			} finally {
				sign.release();
			}
		});
		assert.equal(attempt.status, "done");
	});
});
