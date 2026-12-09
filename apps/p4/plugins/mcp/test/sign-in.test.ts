// An MCP server's sign-in, beside the things, secrets, environments and providers plugins (the sign-ins and their
// flows), against a fake MCP server with its own OAuth authorization server (`oauth-server.ts`). A server answering 401
// waits for a sign-in; the MCP server flow signs in for the server its attempt names, completed by the browser's return
// to Pi's loopback address or by the address the person pastes; `signIn` keeps the credential in Secrets and the
// connection sends its access token. A token run out is refreshed, the rotated tokens written back to Secrets; a refresh
// refused asks to sign in again. `signIn` refuses another flow's attempt and an attempt at an address the server no
// longer has; a new address drops the sign-in and its secret. The flow refuses a server without a web address.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type AttemptId,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	FileVaultKind,
	isChordError,
	type P4Principal,
	type PluginFacet,
	until,
	withTicks,
} from "@earendil-works/p4/v1";
import { CredentialSignIns, OneThing, Secrets, ServerRuntime, withSecret } from "@earendil-works/p4/v1/server";
import { eventually, within } from "../../../test/until.ts";
import environmentsServer from "../../environments/server.ts";
import type { Attempt } from "../../providers/contract.ts";
import { serveCredentialFlows } from "../../providers/credential-flows.ts";
import { serveCredentialSignIns } from "../../providers/credential-sign-ins.ts";
import secretsServer from "../../secrets/server.ts";
import { type KindServer, kindServer, type Person } from "../../things/test/kind-server.ts";
import { MCP_FLOW, type McpServerId, McpServerKind, type McpStatus, type McpTransport } from "../contract.ts";
import { mcpPlugin } from "../plugin.ts";
import mcpServer from "../server.ts";
import { McpStore } from "../store.ts";
import { browse, type OAuthMcp, oauthMcp } from "./oauth-server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The providers plugin's sign-ins and their flows, without its model providers. */
const signIns = defineFacet((host) => {
	serveCredentialFlows(host);
	serveCredentialSignIns(host);
});

let k: KindServer<typeof McpServerKind>;
let dir: string;
let fake: OAuthMcp;

beforeEach(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "p4-mcp-sign-in-")));
	const runtime: PluginFacet<P4Principal> = {
		name: "pi.server",
		facet: defineFacet((host) =>
			host.serve(ServerRuntime, {
				// The things plugin reads the machine, Secrets the data directory, the connection the home.
				compose: () =>
					({ machine: { user: "ann", hostname: "test" }, dataDir: dir, home: dir }) as unknown as ServerRuntime,
			}),
		),
	};
	k = await kindServer({ name: mcpPlugin.name, root: ROOT, server: mcpServer }, McpServerKind, context, [
		runtime,
		{ name: "pi.secrets", facet: secretsServer },
		{ name: "pi.environments", facet: environmentsServer },
		{ name: "pi.providers", facet: signIns },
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

/** How `person`'s sign-in ended up: `start` starts it, `complete` finishes it once the address to open shows. */
async function signInAs(
	person: Person,
	server: McpServerId,
	complete: (authorization: string, attempt: Attempt) => Promise<void>,
): Promise<Attempt> {
	const sign = await k.host.get(CredentialSignIns, { person: person.person }, context);
	try {
		await sign.start({ flow: MCP_FLOW, method: "oauth", thing: server }, context);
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

/** Server `server`'s stored sign-in token (`""`: none) and OAuth state in Secrets (`undefined`: none). */
async function stored(server: McpServerId) {
	const store = await k.host.get(McpStore, {}, context);
	const secrets = await k.host.get(Secrets, {}, context);
	try {
		const secret = (await store.servers.get(server, context))?.secret ?? "";
		const state =
			secret === ""
				? undefined
				: await withSecret(
						secrets,
						{ thing: server, token: secret },
						(bytes) => JSON.parse(new TextDecoder().decode(bytes)) as { tokens?: { refresh_token?: string } },
						context,
					);
		return { secret, state };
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
		const { secret, state } = await stored(server);
		assert.notEqual(secret, "");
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
		assert.equal(refused, "notThisSignIn");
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
		assert.equal((await stored(server)).secret, "");
	});

	it("a new address drops the sign-in, its secret leaving Secrets", async () => {
		const ann = await k.person("Ann");
		const server = await makeAs(ann);
		const attempt = await signedIn(ann, server);
		await k.holding(ann, k.pi, server, (ref, ctx) => withTicks(ref, "edit")!.signIn({ attempt }, ctx));
		const { secret } = await stored(server);
		assert.ok(await inSecrets(server, secret));
		await k.holding(ann, k.pi, server, (ref, ctx) =>
			withTicks(ref, "edit")!.setTransport({ transport: { kind: "http", url: `${fake.url}/other` } }, ctx),
		);
		assert.equal((await stored(server)).secret, "");
		assert.equal(await inSecrets(server, secret), false);
	});
});
