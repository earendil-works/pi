// The sign-in of an `mcp.json` file's server by URL (`file-credentials.ts`, the MCP files flow of `sign-in-flow.ts`),
// beside the things, secrets, environments and Auth plugins and a machine kind of its own whose hosts record their
// requests (`test/test-machine.ts`, the box), against a fake MCP server with its own OAuth authorization server
// (`oauth-server.ts`): a person with Edit on Pi's MCP files thing signs in for a server named in a file and reached
// from a box, every request of the sign-in going through the box's fetch; the sign-in is kept in the thing's Secrets
// under the server's key (its alias, its address and, the address a loopback one, the box), which its `signIns` shows;
// a token asked for the key is its access token; after a 401 the server refreshes it through the box's fetch, a refresh
// refused asking for a sign-in. Only a person who may use the box signs in for it; signing out drops the key's sign-in,
// its secret leaving Secrets. A secret a keep put but never selected (noted pending) leaves Secrets at the next write
// and at activation, as does at activation one whose pending note a crash lost. At most 64 servers' last challenges are
// kept per MCP files thing.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type PiRoamPrincipal,
	type PluginFacet,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { Attempt } from "@earendil-works/pi-roam/v1/auth";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { mcpNamespace, OneThing, ServerRuntime, ThingRecords } from "@earendil-works/pi-roam/v1/server";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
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
import { BoxConnects, connectedBoxes, TestBox } from "../../../test/test-machine.ts";
import type { Person } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import type { McpServerKey } from "../contract.ts";
import { McpFileCredentials } from "../file-credentials.ts";
import { type McpFilesId, McpFilesKind } from "../files-kind.ts";
import { McpFilesStore } from "../files-store.ts";
import { serverKey } from "../own.ts";
import { mcpPlugin } from "../plugin.ts";
import mcpServer from "../server.ts";
import { browse, type OAuthMcp, oauthMcp } from "./oauth-server.ts";

/** The secrets plugin's records' owner on the things store: its name. */
const SECRETS_OWNER = ids.plugin("pi.secrets");

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof McpFilesKind>;
let dir: string;
let fake: OAuthMcp;
let boxes: BoxConnects;
let box: MachineId;
let files: McpFilesId;

beforeEach(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-mcp-file-sign-in-")));
	const runtime: PluginFacet<PiRoamPrincipal> = {
		name: "pi.server",
		facet: defineFacet((host) => {
			// This Pi's mcp.json, absent (`standInConfig`): `McpStore` fences its keeper's writes by it.
			serveConfigFiles(host);
			host.serve(ServerRuntime, {
				compose: () =>
					({
						machine: { user: "ann", hostname: "test" },
						config: standInConfig(),
						dataDir: dir,
						home: dir,
						// Read when used: the machine keeper holds a machine's judgement through this host's root.
						get host() {
							return k.host;
						},
					}) as unknown as ServerRuntime,
			});
		}),
	};
	boxes = new BoxConnects();
	k = await kindServer({ name: mcpPlugin.name, root: ROOT, server: mcpServer }, McpFilesKind, context, [
		runtime,
		await pluginFacet(builtInPlugin("secrets"), "server", context),
		await pluginFacet(builtInPlugin("environments"), "server", context),
		await pluginFacet(builtInPlugin("auth"), "server", context),
		connectedBoxes(boxes),
	]);
	const vault = await k.host.get(OneThing, { kind: FileVaultKind.name }, context);
	await until(vault.thing, (thing) => thing !== "", within("the file vault", context));
	vault.release();
	const seeded = await k.host.get(OneThing, { kind: McpFilesKind.name }, context);
	// The seeded thing of the MCP files kind.
	files = (await until(seeded.thing, (thing) => thing !== "", within("Pi's MCP files", context))) as McpFilesId;
	seeded.release();
	const owner = { kind: "person", person: (await k.person("Owner")).person } as const;
	// The make made a thing of the box kind.
	box = (await k.things.make(
		{ kind: TestBox.name, name: "Box", workspace: k.pi, input: {}, by: owner },
		context,
	)) as MachineId;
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

/** The key of the file's server "secure" at the fake's loopback address, reached from the box. */
function key(): McpServerKey {
	return serverKey(mcpNamespace("secure"), fake.url, box);
}

/**
 * `person`'s sign-in for the server "secure" at the fake's address from the box, started through Pi's MCP files thing
 * (Edit), the browser returning to Pi's loopback address: how it ended.
 */
async function signInAs(person: Person): Promise<Attempt> {
	const sign = await k.host.get(CredentialSignIns, { person: person.person }, context);
	try {
		await k.holding(person, k.pi, files, (ref, ctx) =>
			withTicks(ref, "edit")!.startSignIn({ method: "oauth", alias: "secure", url: fake.url, machine: box }, ctx),
		);
		const asking = await until(
			sign.attempt,
			(attempt) => attempt?.status === "ended" || (attempt?.status === "working" && attempt.prompt !== null),
			within("the address to open", context),
		);
		if (asking?.status === "working") {
			const opened = asking.notices.find((notice) => notice.type === "auth_url");
			assert.ok(opened?.type === "auth_url", "the address to open shows before the question");
			await fetch(await browse(opened.url));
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

/** Signs `person` in and keeps the sign-in through the thing. */
async function signedIn(person: Person): Promise<void> {
	const attempt = await signInAs(person);
	assert.equal(attempt.status, "done");
	await k.holding(person, k.pi, files, (ref, ctx) =>
		withTicks(ref, "edit")!.signIn({ attempt: attempt.attempt }, ctx),
	);
}

/** The token server code gets for the key now (`McpFileCredentials.token`), or after a 401 with `stale`. */
async function tokenOf(stale?: string): Promise<string> {
	const credentials = await k.host.get(McpFileCredentials, {}, context);
	try {
		const at = { files, key: key(), url: fake.url, machine: box, workspace: k.pi };
		const answer =
			stale === undefined
				? await credentials.token(at, context)
				: await credentials.unauthorized({ at, token: stale, challenge: "" }, context);
		return answer.kind === "token" ? answer.token : "signIn";
	} finally {
		credentials.release();
	}
}

/** The Secrets tokens bound to Pi's MCP files thing. */
async function bound(): Promise<string[]> {
	const records = await k.host.get(ThingRecords, {}, context);
	try {
		return (await records.records.ofThing.page({ owner: SECRETS_OWNER, thing: files }, 50, context)).items.map(
			({ token }) => token,
		);
	} finally {
		records.release();
	}
}

/**
 * A secret of Pi's MCP files thing noted pending and never selected, as a keep that stopped between its put and its
 * selection leaves it: its token.
 */
async function strayPending(): Promise<string> {
	const secrets = await k.host.get(Secrets, {}, context);
	const store = await k.host.get(McpFilesStore, {}, context);
	try {
		const token = await secrets.put({ thing: files, value: new TextEncoder().encode("{}") }, context);
		await store.addPending({ thing: files, token }, context);
		assert.deepEqual(await bound(), [token]);
		return token;
	} finally {
		secrets.release();
		store.release();
	}
}

/** The keys Pi's MCP files thing shows signed in, as `person` reads them. */
function signIns(person: Person): Promise<string[]> {
	return k.holding(person, k.pi, files, async (ref) => Object.keys(withTicks(ref, "read")!.signIns.value));
}

describe("a file server's sign-in", () => {
	it("goes through the box's fetch, and is kept under the server's key", async () => {
		const ann = await k.person("Ann");
		await signedIn(ann);
		assert.equal(fake.exchanges(), 1);
		assert.ok(boxes.fetched.includes("POST /token"), `the code exchange left from the box: ${boxes.fetched}`);
		assert.ok(boxes.fetched.includes("POST /register"), "the registration too");
		assert.ok(
			boxes.fetched.some((line) => line.startsWith("GET /.well-known/")),
			"and the discovery",
		);
		assert.deepEqual(await signIns(ann), [key()]);
		assert.match(
			key(),
			/^mcp__secure\|http:\/\/127\.0\.0\.1:\d+\/mcp\|/,
			"a loopback address keyed with its machine",
		);
		assert.equal((await bound()).length, 1);
	});

	it("where the service registers no client, says to add the server in Settings: a file names no app", async () => {
		await fake.close();
		fake = await oauthMcp({ app: { clientId: "app-1", redirect: "http://127.0.0.1/callback" } });
		const attempt = await signInAs(await k.person("Ann"));
		assert.ok(attempt.status === "ended");
		assert.deepEqual(attempt.failure.said, {
			kind: "theirs",
			text:
				"This service only signs in apps registered beforehand. An mcp.json file here can't name one: add the " +
				"server in Settings (New, MCP server), with Sign-in app set to Your own app.",
		});
	});

	it("answers its access token, and after a 401 a refreshed one, refreshed through the box's fetch", async () => {
		const ann = await k.person("Ann");
		await signedIn(ann);
		assert.equal(await tokenOf(), "access-1");
		const before = boxes.fetched.filter((line) => line === "POST /token").length;
		fake.expire();
		assert.equal(await tokenOf("access-1"), "access-2");
		assert.equal(fake.refreshes(), 1);
		assert.equal(
			boxes.fetched.filter((line) => line === "POST /token").length,
			before + 1,
			"the refresh left from the box",
		);
		assert.equal(await tokenOf(), "access-2", "the rotated tokens kept");
	});

	it("asks for a sign-in when no refresh renews the token, or none is kept", async () => {
		assert.equal(await tokenOf(), "signIn", "none kept");
		const ann = await k.person("Ann");
		await signedIn(ann);
		fake.refuseRefresh();
		fake.expire();
		assert.equal(await tokenOf("access-1"), "signIn");
	});

	it("keeps the last challenge of at most 64 servers per MCP files thing, the oldest let go", async () => {
		const credentials = await k.host.get(McpFileCredentials, {}, context);
		try {
			const challenge = 'Bearer resource_metadata="https://example.com/rm", scope="read"';
			const keyOf = (n: number) => serverKey(mcpNamespace("web"), `https://example.com/${n}`, box);
			for (let n = 0; n <= 64; n++) {
				const at = { files, key: keyOf(n), url: `https://example.com/${n}`, machine: box, workspace: k.pi };
				await credentials.unauthorized({ at, token: "", challenge }, context);
			}
			const kept = async (n: number) => (await credentials.challenge({ files, key: keyOf(n) }, context)).scope;
			assert.equal(await kept(0), "", "the oldest challenge let go");
			assert.equal(await kept(1), "read");
			assert.equal(await kept(64), "read");
		} finally {
			credentials.release();
		}
	});

	it("signs out: the key's sign-in dropped, its secret leaving Secrets", async () => {
		const ann = await k.person("Ann");
		await signedIn(ann);
		await k.holding(ann, k.pi, files, (ref, ctx) => withTicks(ref, "edit")!.signOut({ key: key() }, ctx));
		assert.deepEqual(await signIns(ann), []);
		assert.deepEqual(await bound(), []);
		assert.equal(await tokenOf(), "signIn");
	});

	it("removes a secret a keep put but never selected at the next write", async () => {
		const stray = await strayPending();
		const ann = await k.person("Ann");
		await signedIn(ann);
		const kept = await bound();
		assert.equal(kept.length, 1, "the selected one alone");
		assert.ok(!kept.includes(stray), "the stray one gone");
	});

	it("removes a secret a keep put but never selected at activation", async () => {
		const stray = await strayPending();
		await k.reload();
		(await k.host.get(McpFileCredentials, {}, context)).release();
		await eventually(bound, (tokens) => !tokens.includes(stray));
	});

	it("removes at activation a secret a keep put whose pending note a crash lost", async () => {
		const ann = await k.person("Ann");
		await signedIn(ann);
		const selected = await bound();
		const secrets = await k.host.get(Secrets, {}, context);
		let stray: string;
		try {
			stray = await secrets.put({ thing: files, value: new TextEncoder().encode("{}") }, context);
		} finally {
			secrets.release();
		}
		await k.reload();
		(await k.host.get(McpFileCredentials, {}, context)).release();
		await eventually(bound, (tokens) => !tokens.includes(stray));
		assert.deepEqual(await bound(), selected, "the selected one stays");
		assert.deepEqual(await signIns(ann), [key()]);
	});

	it("is refused to a person who may not use the box", async () => {
		const leo = await k.person("Leo");
		await k.role(k.pi, box, { kind: "person", person: leo.person }, "viewer");
		const refused = await k
			.holding(leo, k.pi, files, (ref, ctx) =>
				withTicks(ref, "edit")!.startSignIn({ method: "oauth", alias: "secure", url: fake.url, machine: box }, ctx),
			)
			.then(
				() => "started",
				(error: unknown) => String(error),
			);
		assert.match(refused, /not available to the caller/);
		const store = await k.host.get(McpFilesStore, {}, context);
		assert.deepEqual((await store.signIns.get(files, context))?.signIns ?? {}, {});
		store.release();
	});
});
