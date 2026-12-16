// An MCP server signed in through a sign-in source (`McpSignInSources`), beside the things, secrets and environments
// plugins and a test plugin contributing a source (`test.source`, its token set by the test), against the fake MCP
// server over HTTP asking for that token: only the source's maker makes one, at the source's address (not a person,
// not another plugin, not another address); its requests carry the source's token; signed out there, it waits, and
// connects once the source signs in; its address and sign-in are the source's (no new transport, no sign-in of its
// own); Read shows what it is signed in through; its deletion is told to the source.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	isChordError,
	type P4Principal,
	type PluginFacet,
	type Source,
	until,
	withTicks,
} from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import {
	builtInPlugin,
	ids,
	type KindServer,
	kindServer,
	pluginFacet,
	standInConfig,
	within,
} from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { McpSignInSources } from "../contract.server.ts";
import { type McpServerId, McpServerKind, type McpStatus } from "../contract.ts";
import { mcpPlugin } from "../plugin.ts";
import mcpServer from "../server.ts";
import { serveConfigFiles } from "./config-stand-in.ts";
import { type HttpMcp, httpMcp } from "./http-server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The test source's maker. */
const MAKER = ids.plugin("test.source");

let k: KindServer<typeof McpServerKind>;
let dir: string;
let http: HttpMcp;
/** Where the source signs in now. */
let at: string;
/** The source's token now (`undefined`: signed out), and the servers it heard were deleted. */
let token: { set(value: string | undefined): void } | undefined;
const gone: string[] = [];

beforeEach(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "p4-mcp-source-")));
	http = await httpMcp();
	http.requireBearer("secret-1");
	at = http.url;
	gone.length = 0;
	const runtime: PluginFacet<P4Principal> = {
		name: "pi.server",
		facet: defineFacet((host) => {
			// This Pi's mcp.json, absent (`config-stand-in.ts`).
			serveConfigFiles(host);
			host.serve(ServerRuntime, {
				compose: () =>
					({
						machine: { user: "ann", hostname: "test" },
						config: standInConfig(),
						dataDir: dir,
						stateDir: dir,
						home: dir,
					}) as unknown as ServerRuntime,
			});
		}),
	};
	const source: PluginFacet<P4Principal> = {
		name: "test.source",
		facet: defineFacet((host) =>
			contribute(host, "test.source.source", (object) => {
				const now = object.writable<string | undefined>("secret-1");
				token = now;
				object.contribute(McpSignInSources, [
					{
						source: "test",
						maker: MAKER,
						label: { namespace: "test", key: "label", params: [] },
						signedOut: { namespace: "test", key: "signedOut", params: [] },
						url: () => at,
						token: async () => now.value,
						changes: now,
						gone: async (server) => {
							gone.push(server);
						},
					},
				]);
			}),
		),
	};
	k = await kindServer({ name: mcpPlugin.name, root: ROOT, server: mcpServer }, McpServerKind, context, [
		runtime,
		await pluginFacet(builtInPlugin("secrets"), "server", context),
		await pluginFacet(builtInPlugin("environments"), "server", context),
		source,
	]);
});

afterEach(async () => {
	try {
		await k.close();
	} finally {
		await http.close();
		await rm(dir, { recursive: true, force: true });
	}
});

/** Makes an MCP server named "Sourced" at `url` through the test source, by `by`. */
function makeBy(by: Source, url = http.url): Promise<McpServerId> {
	// The make made a thing of the MCP server kind.
	return k.things.make(
		{
			kind: McpServerKind.name,
			name: "Sourced",
			workspace: k.pi,
			input: { transport: { kind: "http", url }, source: "test" },
			by,
		},
		context,
	) as Promise<McpServerId>;
}

/** The message key `promise` was refused with, else its code, else `made`. */
async function refusal(promise: Promise<unknown>): Promise<string> {
	try {
		await promise;
		return "made";
	} catch (error) {
		if (!isChordError(error)) throw error;
		return (error.details as { message?: { key?: string } } | undefined)?.message?.key ?? error.code;
	}
}

/** Whether `status` is `kind`. */
const is =
	(kind: McpStatus["kind"]) =>
	(status: McpStatus): boolean =>
		status.kind === kind;

describe("a server signed in through a source", () => {
	it("is made only by the source's maker, at the source's address", async () => {
		const ann = await k.person("Ann");
		assert.equal(await refusal(makeBy({ kind: "person", person: ann.person })), "sourceFixed", "not a person");
		assert.equal(
			await refusal(makeBy({ kind: "plugin", plugin: ids.plugin("other") })),
			"sourceFixed",
			"nor another",
		);
		assert.equal(
			await refusal(makeBy({ kind: "plugin", plugin: MAKER }, `${http.url}/x`)),
			"sourceFixed",
			"nor elsewhere",
		);
		assert.equal(typeof (await makeBy({ kind: "plugin", plugin: MAKER })), "string");
	});

	it("sends the source's token; signed out it waits, and connects once the source signs in again", async () => {
		const ann = await k.person("Ann");
		const server = await makeBy({ kind: "plugin", plugin: MAKER });
		await k.holding(ann, k.pi, server, async (ref, ctx) => {
			const read = withTicks(ref, "read")!;
			await until(read.status, is("connected"), within("connected with the token", ctx));
			assert.deepEqual(read.source.value, { label: { namespace: "test", key: "label", params: [] } });
			// Signed out at the source: the live connection starts over and waits, without a Reconnect.
			token!.set(undefined);
			const waiting = await until(read.status, is("signIn"), within("signed out", ctx));
			assert.equal(waiting.kind === "signIn" ? waiting.problem.message.key : "", "signedOut");
			token!.set("secret-1");
			await until(read.status, is("connected"), within("connected again", ctx));
		});
	});

	it("keeps its address and sign-in: no new transport, no sign-in of its own", async () => {
		const ann = await k.person("Ann");
		const server = await makeBy({ kind: "plugin", plugin: MAKER });
		const refusals = await k.holding(ann, k.pi, server, async (ref, ctx) => {
			const edit = withTicks(ref, "edit")!;
			return [
				await refusal(edit.setTransport({ transport: { kind: "http", url: "https://elsewhere.example" } }, ctx)),
				await refusal(edit.startSignIn({ method: "oauth" }, ctx)),
			];
		});
		assert.deepEqual(refusals, ["sourceFixed", "sourceFixed"]);
	});

	it("is told to its source once deleted", async () => {
		const server = await makeBy({ kind: "plugin", plugin: MAKER });
		await k.things.remove({ workspace: k.pi, thing: server }, context);
		await eventually(
			() => gone.length,
			(count) => count === 1,
		);
		assert.deepEqual(gone, [server]);
	});

	it("moves with its source to a new address, its token never sent to the old one", async () => {
		const ann = await k.person("Ann");
		const server = await makeBy({ kind: "plugin", plugin: MAKER });
		const next = await httpMcp();
		next.requireBearer("secret-2");
		try {
			await k.holding(ann, k.pi, server, async (ref, ctx) => {
				const edit = withTicks(ref, "edit")!;
				await until(edit.status, is("connected"), within("connected", ctx));
				// Signed in at another address: the old one answers 401 to any token now.
				http.requireBearer("nobody");
				at = next.url;
				token!.set("secret-2");
				await until(
					edit.transport,
					(transport) => transport?.kind === "http" && transport.url === next.url,
					within("moved", ctx),
				);
				await until(edit.status, is("connected"), within("connected at the new address", ctx));
			});
			assert.ok(!http.authorizations().includes("Bearer secret-2"), "the new token never went to the old address");
		} finally {
			await next.close();
		}
	});
});
