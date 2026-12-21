// An MCP server's sign-in, beside the things, secrets, environments and Auth plugins (the sign-ins and their flows),
// against a fake MCP server with its own OAuth authorization server (`oauth-server.ts`). A server answering 401 waits
// for a sign-in, started only through the server (Edit: not a Viewer, not a page naming it); the flow follows the
// server's challenge, refuses clear text off this machine and a server without a web address, and is completed by the
// browser's return to Pi's loopback address or by the address the person pastes, and stopped when the server's address
// changes while the person is at the authorization server; `signIn` keeps the credential in
// Secrets and the connection sends its access token. A token run out is refreshed, the rotated tokens written back to
// Secrets; a refresh refused asks to sign in again. `signIn` refuses an attempt for another server or another flow
// (leaving it for its own) and one at an address the server no longer has (its secret going again); signing in again
// and out, and a new address, each take the replaced secret out of Secrets; an alias change keeps the sign-in. A reload
// after an interrupted selection keeps the committed token and removes its predecessor.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	isChordError,
	type PiRoamPrincipal,
	type PluginFacet,
	until,
	withCancel,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { Attempt, AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing, ServerRuntime, ThingRecords, Things } from "@earendil-works/pi-roam/v1/server";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import {
	builtInPlugin,
	ids,
	type KindServer,
	kindServer,
	pluginFacet,
	serveConfigFiles,
	standInConfig,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { Person } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { type McpServerId, McpServerKind, type McpStatus, type McpTransport } from "../contract.ts";
import { KeyedLine } from "../keyed-line.ts";
import type { MCP_FLOW } from "../own.ts";
import { mcpPlugin } from "../plugin.ts";
import mcpServer from "../server.ts";
import { McpSignIns } from "../sign-ins.ts";
import { McpStore } from "../store.ts";
import { browse, type OAuthMcp, oauthMcp } from "./oauth-server.ts";

/** The secrets plugin's records' owner on the things store: its name. */
const SECRETS_OWNER = ids.plugin("pi.secrets");

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof McpServerKind>;
let dir: string;
let fake: OAuthMcp;

beforeEach(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-mcp-sign-in-")));
	const runtime: PluginFacet<PiRoamPrincipal> = {
		name: "pi.server",
		facet: defineFacet((host) => {
			// This Pi's mcp.json, absent (`standInConfig`): `McpStore` fences its keeper's writes by it.
			serveConfigFiles(host);
			host.serve(ServerRuntime, {
				// The things plugin reads the machine, Secrets the data directory, the connection the home.
				compose: () =>
					({
						machine: { user: "ann", hostname: "test" },
						config: standInConfig(),
						dataDir: dir,
						stateDir: dir,
						home: dir,
						// Read when used: server code holding a thing holds it through this host's root.
						get host() {
							return k.host;
						},
					}) as unknown as ServerRuntime,
			});
		}),
	};
	k = await kindServer({ name: mcpPlugin.name, root: ROOT, server: mcpServer }, McpServerKind, context, [
		runtime,
		await pluginFacet(builtInPlugin("secrets"), "server", context),
		await pluginFacet(builtInPlugin("environments"), "server", context),
		// The sign-ins and their flows.
		await pluginFacet(builtInPlugin("auth"), "server", context),
	]);
	const vault = await k.host.get(OneThing, { kind: FileVaultKind.name }, context);
	await until(vault.thing, (thing) => thing !== "", within("the file vault", context));
	vault.release();
	fake = await oauthMcp();
});

afterEach(async () => {
	try {
		await k.close();
	} finally {
		await fake.close();
		await rm(dir, { recursive: true, force: true });
	}
});

/** Makes an MCP server named "Fake" reached through `transport` (the fake's address by default), as `person`. */
function makeAs(person: Person, transport: McpTransport = { kind: "http", url: fake.url }): Promise<McpServerId> {
	// The make made a thing of the MCP server kind.
	return k.things.make(
		{
			kind: McpServerKind.name,
			name: "Fake",
			workspace: k.pi,
			input: { transport },
			by: { kind: "person", person: person.person },
		},
		context,
	) as Promise<McpServerId>;
}

/** Whether `status` is `kind`. */
const is =
	(kind: McpStatus["kind"]) =>
	(status: McpStatus): boolean =>
		status.kind === kind;

/** The message key of the problem `status` holds. */
function problemKey(status: McpStatus): string | undefined {
	return status.kind === "connected" ? undefined : status.problem?.message.key;
}

/**
 * How `person`'s sign-in at `server` ended up: started through the server (Edit), once its status settled (its first
 * connect over, a 401's challenge seen); `complete` finishes it once the address to open shows.
 */
async function signInAs(
	person: Person,
	server: McpServerId,
	complete: (authorization: string, attempt: Attempt) => Promise<void>,
): Promise<Attempt> {
	const sign = await k.host.get(CredentialSignIns, { person: person.person }, context);
	try {
		await k.holding(person, k.pi, server, async (ref, ctx) => {
			const edit = withTicks(ref, "edit")!;
			await until(edit.status, (status) => status.kind !== "connecting", within("the first connect", ctx));
			await edit.startSignIn({ method: "oauth" }, ctx);
		});
		const asking = await until(
			sign.attempt,
			(attempt) => attempt?.status === "ended" || (attempt?.status === "working" && attempt.prompt !== null),
			within("the address to open", context),
		);
		if (asking?.status === "working") {
			const opened = asking.notices.find((notice) => notice.type === "auth_url");
			assert.ok(opened?.type === "auth_url", "the address to open shows before the question");
			await complete(opened.url, asking);
		}
		const ended = await until(
			sign.attempt,
			(attempt) => attempt?.status === "done" || attempt?.status === "ended",
			within("the sign-in's end", context),
		);
		assert.ok(ended !== null);
		return ended;
	} finally {
		sign.release();
	}
}

/** The browser returns to Pi's loopback address (the browser on Pi's machine). */
async function returning(authorization: string): Promise<void> {
	await fetch(await browse(authorization));
}

/** Server `server`'s stored sign-in token (`""`: none) and its OAuth state in Secrets (`undefined`: none). */
async function stored(server: McpServerId) {
	const store = await k.host.get(McpStore, {}, context);
	const secrets = await k.host.get(Secrets, {}, context);
	try {
		const token = (await store.servers.get(server, context))?.token ?? "";
		const state =
			token === ""
				? undefined
				: await withSecret(
						secrets,
						{ thing: server, token },
						(bytes) => JSON.parse(new TextDecoder().decode(bytes)) as { tokens?: { refresh_token?: string } },
						context,
					);
		return { token, state };
	} finally {
		store.release();
		secrets.release();
	}
}

/** Whether Secrets still has `token` of `server`. */
async function inSecrets(server: McpServerId, token: string): Promise<boolean> {
	const secrets = await k.host.get(Secrets, {}, context);
	try {
		return await secrets.get({ thing: server, token }, context).then(
			() => true,
			() => false,
		);
	} finally {
		secrets.release();
	}
}

/** The Secrets tokens bound to `server`. */
async function bound(server: McpServerId): Promise<string[]> {
	const records = await k.host.get(ThingRecords, {}, context);
	try {
		return (await records.records.ofThing.page({ owner: SECRETS_OWNER, thing: server }, 50, context)).items.map(
			({ token }) => token,
		);
	} finally {
		records.release();
	}
}

/** The message key `promise` was refused with. */
async function refusal(promise: Promise<unknown>): Promise<string> {
	try {
		await promise;
		return "admitted";
	} catch (error) {
		if (!isChordError(error)) throw error;
		// The refusal's details are the plugin's own: `{ message }`.
		return (error.details as { message?: { key?: string } } | undefined)?.message?.key ?? error.code;
	}
}

/** Signs `person` in at `server` while held, the browser returning: the finished attempt. */
async function signedIn(person: Person, server: McpServerId): Promise<AttemptId> {
	const attempt = await signInAs(person, server, returning);
	assert.equal(attempt.status, "done");
	return attempt.attempt;
}

describe("signing in", () => {
	it("a server answering 401 waits for a sign-in; the browser's return signs in, and the connection sends the token", async () => {
		const ann = await k.person("Ann");
		const server = await makeAs(ann);
		await k.holding(ann, k.pi, server, async (ref, ctx) => {
			const edit = withTicks(ref, "edit")!;
			const waiting = await until(edit.status, is("signIn"), within("the sign-in asked", ctx));
			assert.equal(problemKey(waiting), "signInNeeded");
			const attempt = await signedIn(ann, server);
			await edit.signIn({ attempt }, ctx);
			await until(edit.status, is("connected"), within("connected", ctx));
			assert.deepEqual(
				edit.tools.value.map(({ name }) => name),
				["echo"],
			);
		});
		const { token, state } = await stored(server);
		assert.notEqual(token, "");
		assert.equal(state?.tokens?.refresh_token, "refresh-1", "the tokens are in Secrets, never in the store");
		assert.equal(fake.registrations(), 1);
	});

	it("a pasted address finishes the sign-in too (a browser elsewhere)", async () => {
		const ann = await k.person("Ann");
		const server = await makeAs(ann);
		const attempt = await signInAs(ann, server, async (authorization, asking) => {
			assert.ok(asking.status === "working" && asking.prompt !== null);
			const sign = await k.host.get(CredentialSignIns, { person: ann.person }, context);
			try {
				await sign.answer({ prompt: asking.prompt.prompt, value: await browse(authorization) }, context);
			} finally {
				sign.release();
			}
		});
		assert.equal(attempt.status, "done");
		assert.equal(attempt.thing, server, "the attempt names its server");
	});

	it("follows the server's challenge to its metadata elsewhere", async () => {
		const elsewhere = await oauthMcp({ metadataAt: "/meta/mcp" });
		try {
			const ann = await k.person("Ann");
			const server = await makeAs(ann, { kind: "http", url: elsewhere.url });
			const attempt = await signInAs(ann, server, returning);
			assert.equal(attempt.status, "done");
			assert.equal(elsewhere.registrations(), 1);
		} finally {
			await elsewhere.close();
		}
	});

	it("an address in clear text off this machine doesn't sign in", async () => {
		const ann = await k.person("Ann");
		const server = await makeAs(ann, { kind: "http", url: "http://mcp.example.invalid/mcp" });
		const attempt = await signInAs(ann, server, async () => assert.fail("no address to open"));
		assert.ok(attempt.status === "ended");
		assert.deepEqual(attempt.failure.said, {
			kind: "theirs",
			text: "Signing in needs the server's address to start with https://.",
		});
	});

	// A page's start naming a thing is Auth's to refuse (its `credential-sign-ins.test.ts`).
	it("starts only through the server: a Viewer can't", async () => {
		const ann = await k.person("Ann");
		const server = await makeAs(ann);
		const leo = await k.person("Leo");
		await k.role(k.pi, k.pi, { kind: "person", person: leo.person }, "viewer");
		assert.ok(!(await k.granted(leo, k.pi, server)).includes("startSignIn"));
		assert.equal(fake.registrations(), 0, "nothing reached the server");
	});

	it("stops a sign-in whose server's address changes while the person is at the authorization server", async () => {
		const ann = await k.person("Ann");
		const server = await makeAs(ann);
		const attempt = await signInAs(ann, server, async (authorization) => {
			const store = await k.host.get(McpStore, {}, context);
			const elsewhere = { kind: "http", url: "https://elsewhere.example/mcp" } as const;
			const changed = await store.setTransport(
				{ server, transport: elsewhere, writer: { kind: "caller" } },
				context,
			);
			assert.equal(changed, "written");
			// The browser comes back after the change: too late, whether Pi still listens or not.
			await browse(authorization)
				.then((back) => fetch(back))
				.catch(() => undefined);
		});
		assert.ok(attempt.status === "ended");
		assert.deepEqual(attempt.failure.said, {
			kind: "theirs",
			text: "The server changed, or device policy held it back, while you were signing in. Sign in again.",
		});
		assert.equal((await stored(server)).token, "", "signed in nowhere");
	});

	it("the flow refuses a server without a web address", async () => {
		const ann = await k.person("Ann");
		const server = await makeAs(ann, { kind: "stdio", command: process.execPath, args: ["-e", ""] });
		const attempt = await signInAs(ann, server, async () => assert.fail("no address to open"));
		assert.equal(attempt.status, "ended");
	});
});

describe("refreshing", () => {
	it("refreshes a token run out and writes the rotated tokens back to Secrets", async () => {
		const ann = await k.person("Ann");
		const server = await makeAs(ann);
		await k.holding(ann, k.pi, server, async (ref, ctx) => {
			const edit = withTicks(ref, "edit")!;
			await until(edit.status, is("signIn"), within("the sign-in asked", ctx));
			await edit.signIn({ attempt: await signedIn(ann, server) }, ctx);
			await until(edit.status, is("connected"), within("connected", ctx));
			fake.expire();
			await edit.reconnect(ctx);
			await eventually(
				() => fake.refreshes(),
				(count) => count === 1,
			);
			await until(edit.status, is("connected"), within("connected again", ctx));
		});
		assert.equal(fake.refreshes(), 1);
		assert.equal((await stored(server)).state?.tokens?.refresh_token, "refresh-2");
	});

	it("a refused refresh asks to sign in again", async () => {
		const ann = await k.person("Ann");
		const server = await makeAs(ann);
		await k.holding(ann, k.pi, server, async (ref, ctx) => {
			const edit = withTicks(ref, "edit")!;
			await until(edit.status, is("signIn"), within("the sign-in asked", ctx));
			await edit.signIn({ attempt: await signedIn(ann, server) }, ctx);
			await until(edit.status, is("connected"), within("connected", ctx));
			fake.expire();
			fake.refuseRefresh();
			await edit.reconnect(ctx);
			const again = await until(edit.status, is("signIn"), within("signing in again", ctx));
			assert.equal(problemKey(again), "signInAgainNeeded");
		});
	});
});

describe("keeping the sign-in", () => {
	it("selects nothing when its server is closed between the saved credential and the selection, and cleans it up", async (t) => {
		const ann = await k.person("Ann");
		const server = await makeAs(ann);
		const attempt = await signedIn(ann, server);
		// The selection's turn on the server's line comes right after the credential was saved: the thing is marked
		// changing there first, as a change of its address would.
		const run = KeyedLine.prototype.run;
		let marked = false;
		t.mock.method(KeyedLine.prototype, "run", async function (
			this: KeyedLine<McpServerId>,
			...args: Parameters<typeof run>
		) {
			if (!marked && args[0] === server) {
				marked = true;
				await (await k.host.get(Things, {}, context)).markRuns({ thing: server }, context);
			}
			return run.apply(this, args);
		} as typeof run);
		await assert.rejects(
			k.holding(ann, k.pi, server, (ref, ctx) => withTicks(ref, "edit")!.signIn({ attempt }, ctx)),
			{ code: "forbidden" },
			"refused at the selection",
		);
		assert.equal((await stored(server)).token, "", "nothing selected");
		assert.deepEqual(await bound(server), [], "the saved credential cleaned up");
	});

	it("refuses another flow's attempt", async () => {
		const ann = await k.person("Ann");
		const server = await makeAs(ann);
		const sign = await k.host.get(CredentialSignIns, { person: ann.person }, context);
		// Another flow's finished sign-in, as server code holds one.
		const attempt = await sign.hold({ flow: "pi.providers.anthropic" as typeof MCP_FLOW, credential: {} }, context);
		sign.release();
		const refused = await k.holding(ann, k.pi, server, (ref, ctx) =>
			refusal(withTicks(ref, "edit")!.signIn({ attempt }, ctx)),
		);
		assert.equal(refused, "noAttempt");
	});

	it("refuses a sign-in at an address the server no longer has, its secret gone", async () => {
		const ann = await k.person("Ann");
		const server = await makeAs(ann);
		const attempt = await signedIn(ann, server);
		const refused = await k.holding(ann, k.pi, server, async (ref, ctx) => {
			const edit = withTicks(ref, "edit")!;
			await edit.setTransport({ transport: { kind: "http", url: `${fake.url}/other` } }, ctx);
			return refusal(edit.signIn({ attempt }, ctx));
		});
		assert.equal(refused, "addressChanged");
		assert.equal((await stored(server)).token, "");
		assert.deepEqual(await bound(server), [], "the secret it put went again");
	});

	it("refuses an attempt for another server at the same address, leaving it for its own", async () => {
		const ann = await k.person("Ann");
		const first = await makeAs(ann);
		const second = await makeAs(ann);
		const attempt = await signedIn(ann, first);
		const refused = await k.holding(ann, k.pi, second, (ref, ctx) =>
			refusal(withTicks(ref, "edit")!.signIn({ attempt }, ctx)),
		);
		assert.equal(refused, "noAttempt");
		await k.holding(ann, k.pi, first, (ref, ctx) => withTicks(ref, "edit")!.signIn({ attempt }, ctx));
		assert.notEqual((await stored(first)).token, "");
	});

	it("signs out, and in again: each replaced secret leaves Secrets", async () => {
		const ann = await k.person("Ann");
		const server = await makeAs(ann);
		const keep = async () => {
			const attempt = await signedIn(ann, server);
			await k.holding(ann, k.pi, server, (ref, ctx) => withTicks(ref, "edit")!.signIn({ attempt }, ctx));
			return (await stored(server)).token;
		};
		const first = await keep();
		const second = await keep();
		assert.notEqual(second, first);
		assert.deepEqual(await bound(server), [second], "signed in again: the first secret went");
		await k.holding(ann, k.pi, server, async (ref, ctx) => {
			const edit = withTicks(ref, "edit")!;
			assert.equal(await until(edit.signedIn, (signed) => signed, within("signed in", ctx)), true);
			await edit.signOut({}, ctx);
			await until(edit.signedIn, (signed) => !signed, within("signed out", ctx));
			await until(edit.status, is("signIn"), within("the sign-in asked again", ctx));
		});
		assert.deepEqual(await bound(server), [], "signed out: its secret went");
	});

	it("keeps the selected token across reload when its commit reply is interrupted", async (t) => {
		const ann = await k.person("Ann");
		const server = await makeAs(ann);
		const first = await signedIn(ann, server);
		await k.holding(ann, k.pi, server, (ref, ctx) => withTicks(ref, "edit")!.signIn({ attempt: first }, ctx));
		const previous = (await stored(server)).token;
		const attempt = await signedIn(ann, server);

		using db = new DatabaseSync(k.world.path, { readOnly: true });
		const entry = db.prepare(
			"SELECT revision FROM chord_documents WHERE owner = ? AND namespace = 'chord' AND kind = ? AND key = ? AND retired_at IS NULL",
		);
		const revision = () => entry.get(McpStore.name, mcpPlugin.id("servers"), server)?.revision;
		const before = revision();
		assert.notEqual(before, undefined, "the server's document exists");
		await k.holding(ann, k.pi, server, async (ref, ctx) => {
			const caller = withCancel(ctx);
			const exec = DatabaseSync.prototype.exec;
			const gate = t.mock.method(DatabaseSync.prototype, "exec", function (this: DatabaseSync, sql: string) {
				exec.call(this, sql);
				// Match the keyed document's write, not the earlier commits that create its candidate secret.
				if (sql === "COMMIT" && revision() !== before) caller.cancel(new Error("selection reply interrupted"));
			});
			try {
				await assert.rejects(
					withTicks(ref, "edit")!.signIn({ attempt }, caller.context),
					/selection reply interrupted/,
				);
			} finally {
				gate.mock.restore();
			}
		});

		const tokens = await bound(server);
		assert.equal(tokens.length, 2, "the cancelled reply left both secrets for reconciliation");
		assert.ok(tokens.includes(previous));
		const selected = tokens.find((token) => token !== previous);
		assert.ok(selected);
		await k.reload();
		// Reload publishes the new code before activation finishes its cleanup.
		(await k.host.get(McpSignIns, {}, context)).release();
		assert.deepEqual(await bound(server), [selected], "activation kept only the selected secret");
		const kept = await stored(server);
		assert.equal(kept.token, selected);
		assert.equal(kept.state?.tokens?.refresh_token, "refresh-2");
	});

	it("a new address drops the sign-in, its secret leaving Secrets", async () => {
		const ann = await k.person("Ann");
		const server = await makeAs(ann);
		const attempt = await signedIn(ann, server);
		await k.holding(ann, k.pi, server, (ref, ctx) => withTicks(ref, "edit")!.signIn({ attempt }, ctx));
		const { token } = await stored(server);
		assert.ok(await inSecrets(server, token));
		await k.holding(ann, k.pi, server, (ref, ctx) =>
			withTicks(ref, "edit")!.setTransport({ transport: { kind: "http", url: `${fake.url}/other` } }, ctx),
		);
		assert.equal((await stored(server)).token, "");
		assert.equal(await inSecrets(server, token), false);
	});

	it("keeps the sign-in through an alias change: the alias names the tools only", async () => {
		const ann = await k.person("Ann");
		const server = await makeAs(ann);
		const attempt = await signedIn(ann, server);
		await k.holding(ann, k.pi, server, (ref, ctx) => withTicks(ref, "edit")!.signIn({ attempt }, ctx));
		const { token } = await stored(server);
		await k.holding(ann, k.pi, server, (ref, ctx) => withTicks(ref, "edit")!.setAlias({ alias: "work" }, ctx));
		assert.equal((await stored(server)).token, token, "the sign-in stays the thing's");
		assert.ok(await inSecrets(server, token));
	});
});
