// An MCP server signed in through a sign-in source (`McpSignInSources`), beside the things, secrets and environments
// plugins and a test plugin contributing a source (`test.source`, its token set by the test), against the fake MCP
// server over HTTP asking for that token: only the source's maker makes one, at the source's address (not a person, not
// another plugin, not another address); its requests carry the source's token; signed out there, it waits, and connects
// once the source signs in; its address and sign-in are the source's (no new transport, no sign-in of its own); Read
// shows what it is signed in through; its deletion is told to the source. Under device policy (a pi.json state the test
// publishes): a move both policies refused is made once the new address is let in, with no connection; through the
// wire, a caller's change answers while another holder is revoked during its mark, and a caller that cancels still has
// what committed settled; a connection waiting for a refused move says the policy refused it and connects once the
// source comes back; a move skipped while its workspace was archived is made once restored, opened or not, its old
// address allowed or not; a server deleted while its source moved during the deletion keeps no judgement held.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	isChordError,
	type JsonValue,
	type PiRoamPrincipal,
	type PluginFacet,
	type Source,
	until,
	withCancel,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type ServerConfig, ServerRuntime, ThingBlocks, Things } from "@earendil-works/pi-roam/v1/server";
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
import { eventually } from "../../../test/until.ts";
import { McpConnection } from "../connection.ts";
import { McpSignInSources } from "../contract.server.ts";
import { type McpServerId, McpServerKind, type McpStatus } from "../contract.ts";
import { KeyedLine } from "../keyed-line.ts";
import { mcpPlugin } from "../plugin.ts";
import mcpServer from "../server.ts";
import { McpStore } from "../store.ts";
import { type HttpMcp, httpMcp } from "./http-server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** Allows MCP servers only at `urls` (none: no restriction), as a new state of device policy's pi.json. */
let allow: (urls: readonly string[] | undefined) => void = () => {};

/**
 * A config reader with no file set, but device policy's pi.json, whose state `allow` publishes (as the real reader
 * tells a changed file): nothing restricted at first.
 */
function policedConfig(): ServerConfig {
	const config = standInConfig();
	const stateOf = (urls: readonly string[] | undefined, generation: number) => ({
		...config.piConfig,
		generation,
		layers: {
			admin:
				urls === undefined
					? ({ kind: "absent" } as const)
					: ({
							kind: "read",
							value: { kinds: { [McpServerKind.name]: { allow: urls.map((url) => ({ url })) } } },
							sources: [],
						} as const),
			pi: { kind: "absent" } as const,
		},
	});
	return {
		...config,
		attach: (file) =>
			file.name !== config.piConfig.name
				? config.attach(file)
				: async (observer) => {
						let generation = 1;
						allow = (urls) => {
							const value = stateOf(urls, ++generation);
							// A config state is JSON (the reader parsed it), as the real reader's observers are told it.
							const ops = [["r", value as unknown as JsonValue]] as const;
							observer.advance({ kind: "value", value, ops, retired: false }, context);
						};
						return { value: stateOf(undefined, generation), detach: () => {} };
					},
	} as ServerConfig;
}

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
/** When set, the source's `gone` waits for it (a deletion held while the source is told). */
let goneHeld: PromiseWithResolvers<void> | undefined;

beforeEach(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-mcp-source-")));
	http = await httpMcp();
	http.requireBearer("secret-1");
	at = http.url;
	gone.length = 0;
	goneHeld = undefined;
	const runtime: PluginFacet<PiRoamPrincipal> = {
		name: "pi.server",
		facet: defineFacet((host) => {
			// This Pi's mcp.json, absent (`standInConfig`): `McpStore` fences its keeper's writes by it.
			serveConfigFiles(host);
			host.serve(ServerRuntime, {
				compose: () =>
					({
						machine: { user: "ann", hostname: "test" },
						config: policedConfig(),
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
	const source: PluginFacet<PiRoamPrincipal> = {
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
							await goneHeld?.promise;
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

/** The message key a refusal carries. */
const refusalKey = (error: { readonly details?: { readonly message?: { readonly key?: string } } }) =>
	error.details?.message?.key;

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

	it("keeps its address and sign-in: no new transport, no sign-in or client's secret of its own", async () => {
		const ann = await k.person("Ann");
		const server = await makeBy({ kind: "plugin", plugin: MAKER });
		const refusals = await k.holding(ann, k.pi, server, async (ref, ctx) => {
			const edit = withTicks(ref, "edit")!;
			return [
				await refusal(edit.setTransport({ transport: { kind: "http", url: "https://elsewhere.example" } }, ctx)),
				await refusal(edit.startSignIn({ method: "oauth" }, ctx)),
				await refusal(edit.setClientSecret({ url: http.url, clientId: "c", secret: "s" }, ctx)),
			];
		});
		assert.deepEqual(refusals, ["sourceFixed", "sourceFixed", "sourceFixed"]);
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

describe("a change of what a server runs, through the wire (mark, write, settle)", () => {
	/** A server made by Ann in Pi at the fake server's address, no source; Ann an Editor. */
	async function annsServer() {
		const ann = await k.person("Ann");
		const server = (await k.thingIn(k.pi, "Plain", { transport: { kind: "http", url: http.url } })) as McpServerId;
		return { ann, server };
	}

	it("answers the caller's change while another holder is revoked during its mark, and lets that one in again", async () => {
		const { ann, server } = await annsServer();
		const ben = await k.person("Ben");
		const next = await httpMcp();
		try {
			const holders = await k.holders([ben], k.pi, server);
			const benRef = holders.held[0]!.ref;
			const seen: string[] = [];
			const watch = await benRef.state.watch(context);
			watch.start(async (call) => {
				if (call.kind === "value") seen.push(call.value.kind);
			});
			await k.holding(ann, k.pi, server, (ref, ctx) =>
				withTicks(ref, "edit")!.setTransport({ transport: { kind: "http", url: next.url } }, ctx),
			);
			await until(benRef.state, (state) => state.kind === "live", within("Ben let in again", context));
			assert.ok(
				seen.some((kind) => kind !== "live"),
				`the other holder revoked during the change's mark: ${seen.join(", ")}`,
			);
			await watch.stop();
			await holders.release();
		} finally {
			await next.close();
		}
	});

	it("settles what committed though the caller cancels its change", async (t) => {
		const { ann, server } = await annsServer();
		const caller = withCancel(context);
		// The change's turn on the server's line: the caller cancels as it starts, its mark already the store's.
		const run = KeyedLine.prototype.run;
		t.mock.method(KeyedLine.prototype, "run", function (
			this: KeyedLine<McpServerId>,
			...args: Parameters<typeof run>
		) {
			if (args[0] === server) caller.cancel(new Error("the caller went"));
			return run.apply(this, args);
		} as typeof run);
		await assert.rejects(
			k.holding(ann, k.pi, server, (ref) =>
				withTicks(ref, "edit")!.setTransport(
					{ transport: { kind: "http", url: "https://elsewhere.example/mcp" } },
					caller.context,
				),
			),
		);
		t.mock.restoreAll();
		const row = await (await k.host.get(Things, {}, context)).judgedRow({ thing: server }, context);
		assert.deepEqual(
			[row?.runsState, row?.runs],
			[1, { kind: "url", url: http.url }],
			"its mark settled with what committed, the caller gone",
		);
	});
});

describe("a server signed in through a source, under device policy", () => {
	/** The address `server`'s thing runs at, by its fact. */
	const runsAt = async (server: McpServerId) => {
		const row = await (await k.host.get(Things, {}, context)).judgedRow({ thing: server }, context);
		return row?.runs?.kind === "url" ? row.runs.url : undefined;
	};

	/** Moves the source to `url` (signed in there with `secret`), and waits until its follow of `server` was refused. */
	async function refusedMove(t: TestContext, server: McpServerId, url: string, secret: string): Promise<void> {
		const runs = t.mock.method(KeyedLine.prototype, "run");
		at = url;
		token!.set(secret);
		await eventually(() => {
			if (runs.mock.calls.length === 0) throw new Error("the source's move not tried yet");
		});
		await assert.rejects(runs.mock.calls[0]!.result!, { code: "forbidden" }, "the move refused by the policy");
		runs.mock.restore();
		assert.equal(await runsAt(server), http.url, "still at its old address");
	}

	it("ends a connected attempt while its thing is marked changing, calls refused, and connects again once settled", async () => {
		const server = await makeBy({ kind: "plugin", plugin: MAKER });
		const connection = await k.host.get(McpConnection, { server }, context);
		const things = await k.host.get(Things, {}, context);
		try {
			await until(connection.status, is("connected"), within("connected", context));
			const { token: mark } = await things.markRuns({ thing: server }, context);
			await until(connection.status, (status) => status.kind !== "connected", within("ended while marked", context));
			// Its attempt ended, nothing connected: refused as not connected.
			await assert.rejects(connection.call({ tool: "echo", arguments: {} }, context), (error: object) => {
				assert.equal(refusalKey(error), "notConnected", "a call refused while marked");
				return true;
			});
			await things.settleRuns(
				{ thing: server, token: mark, current: { kind: "known", runs: { kind: "url", url: http.url } } },
				context,
			);
			await until(connection.status, is("connected"), within("connected again once settled", context));
		} finally {
			connection.release();
		}
	});

	it("moves once a new address both policies refused is let in, with no connection", async (t) => {
		const server = await makeBy({ kind: "plugin", plugin: MAKER });
		allow(["https://elsewhere.example/mcp"]);
		await refusedMove(t, server, "https://denied.example/mcp", "secret-2");
		allow(["https://denied.example/mcp"]);
		await eventually(async () => {
			const now = await runsAt(server);
			if (now !== "https://denied.example/mcp") throw new Error(`moved on the relaxation: ${now}`);
		});
	});

	it("connects again when its source comes back to its address after a refused move", async (t) => {
		const server = await makeBy({ kind: "plugin", plugin: MAKER });
		allow([http.url]);
		await refusedMove(t, server, "https://denied.example/mcp", "secret-2");
		const connection = await k.host.get(McpConnection, { server }, context);
		try {
			await until(
				connection.status,
				(status) => status.kind === "failed" && status.problem.message.key === "policyNotAllowed",
				within("the refused move said", context),
			);
			at = http.url;
			token!.set("secret-1");
			await until(connection.status, is("connected"), within("connected back at its address", context));
		} finally {
			connection.release();
		}
	});

	it("moves with its source once restored, with no connection, its old address no longer allowed", async (t) => {
		const workspace = await k.workspace(ids.session("held"));
		const server = (await k.things.make(
			{
				kind: McpServerKind.name,
				workspace,
				name: "Held back",
				input: { transport: { kind: "http", url: http.url }, source: "test" },
				by: { kind: "plugin", plugin: MAKER },
			},
			context,
		)) as McpServerId;
		const next = await httpMcp();
		try {
			const blocks = await k.host.get(ThingBlocks, { thing: server, kind: McpServerKind.name }, context);
			const archived = (on: boolean) => k.things.setArchived({ parent: k.pi, workspace, archived: on }, context);
			// Only the new address allowed: the thing is held back where it is, so nothing opens its connection.
			allow([next.url]);
			await until(blocks.judged, ({ block }) => block?.reason === "notAllowed", within("held back at A", context));
			const runs = t.mock.method(KeyedLine.prototype, "run");
			await archived(true);
			at = next.url;
			token!.set("secret-2");
			await eventually(async () => {
				const results = await Promise.allSettled(runs.mock.calls.map(({ result }) => result));
				if (!results.some((r) => r.status === "fulfilled" && r.value === "gone"))
					throw new Error("the source's move not skipped yet");
			});
			runs.mock.restore();
			await archived(false);
			await until(
				blocks.judged,
				({ block, runs: now }) => block === null && now?.kind === "url" && now.url === next.url,
				within("moved once restored, with no connection", context),
			);
			blocks.release();
		} finally {
			await next.close();
		}
	});

	it("keeps no judgement of a server deleted while its source moved during the deletion", async (t) => {
		const holds = () => k.host.references(ThingBlocks).value.length;
		const before = holds();
		const server = await makeBy({ kind: "plugin", plugin: MAKER });
		goneHeld = Promise.withResolvers();
		await k.things.remove({ workspace: k.pi, thing: server }, context);
		const store = await k.host.get(McpStore, {}, context);
		try {
			await eventually(() => {
				if (!gone.includes(server)) throw new Error("its source not told yet");
			});
			// The thing is gone, its source being told, its document still there: the source moves now.
			const runs = t.mock.method(KeyedLine.prototype, "run");
			at = "https://next.example/mcp";
			token!.set("secret-2");
			await eventually(async () => {
				const results = await Promise.allSettled(runs.mock.calls.map(({ result }) => result));
				if (!results.some((r) => r.status === "fulfilled" && r.value === "gone"))
					throw new Error("the move during the deletion not skipped yet");
			});
			runs.mock.restore();
		} finally {
			goneHeld.resolve();
		}
		await eventually(async () => {
			if ((await store.servers.get(server, context)) !== undefined) throw new Error("its document not retired yet");
		});
		await eventually(() => {
			const now = holds();
			if (now !== before) throw new Error(`no judgement kept of the deleted server: ${now - before} held`);
		});
	});

	it("moves with its source once its workspace is restored, a move skipped while archived", async (t) => {
		const workspace = await k.workspace(ids.session("area"));
		const server = (await k.things.make(
			{
				kind: McpServerKind.name,
				workspace,
				name: "Archived",
				input: { transport: { kind: "http", url: http.url }, source: "test" },
				by: { kind: "plugin", plugin: MAKER },
			},
			context,
		)) as McpServerId;
		const archived = (on: boolean) => k.things.setArchived({ parent: k.pi, workspace, archived: on }, context);
		const next = await httpMcp();
		next.requireBearer("secret-2");
		try {
			// The store's line watched from before the archive: a move of its source is skipped (`gone`) while archived.
			const runs = t.mock.method(KeyedLine.prototype, "run");
			await archived(true);
			at = next.url;
			token!.set("secret-2");
			await eventually(async () => {
				const results = await Promise.allSettled(runs.mock.calls.map(({ result }) => result));
				if (!results.some((r) => r.status === "fulfilled" && r.value === "gone"))
					throw new Error("the source's move not skipped yet");
			});
			runs.mock.restore();
			await archived(false);
			const connection = await k.host.get(McpConnection, { server }, context);
			try {
				await until(connection.status, is("connected"), within("connected at the new address", context));
				assert.equal(await runsAt(server), next.url, "moved once restored");
			} finally {
				connection.release();
			}
		} finally {
			await next.close();
		}
	});
});
