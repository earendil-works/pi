// What an MCP server reaches under device policy (`store.ts`, `sign-ins.ts`, target §4 "Policy"), on one test server
// reading a device policy folder of the test's own (each case its own servers; a case that writes the policy puts it
// back after it): a live transport change never makes a document, writes nothing for the same transport, and refuses a
// keeper's change decided from a file's state no longer current; one to an address the policy doesn't allow is refused,
// nothing written, and the thing's fact still the old address once its mark is settled; an allowed one is written and
// settled at the new address; a pending make's document (no live thing yet) is left untouched; a source request bound
// to a document made again since is `gone`; a thing a change left marked is recovered from its document; no connection
// runs and no sign-in is selected where the policy holds the server back, and the connection tries again once it
// relaxes; a connect under way is abandoned once the policy holds the server back (a new one once relaxed), and an
// attempt captured at an old address never lists its tools once the address moved to another allowed one, nor runs at
// all while the thing's fact committed another address than the one it captured. An older
// store's servers (a document of each version 1 to 5, their things' rows unjudged, as the things table's version 3
// reads an older row) are settled from their documents by the activation pass at the next start.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, afterEach, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeThing, ServerRuntime, ThingBlocks, Things } from "@earendil-works/pi-roam/v1/server";
import { ids, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { eventually } from "../../../test/until.ts";
import { McpConnection } from "../connection.ts";
import { type McpServerId, McpServerKind, type McpStatus } from "../contract.ts";
import { mcpPlugin } from "../plugin.ts";
import { LEGACY_LIFE, McpStore } from "../store.ts";
import { httpMcp } from "./http-server.ts";

let server: TestServer;
let admin: string;
let pi: WorkspaceId;
let made = 0;

const A = { kind: "http", url: "https://a.example/mcp" } as const;
const B = { kind: "http", url: "https://b.example/mcp" } as const;
const CALLER = { kind: "caller" } as const;
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

before(async () => {
	admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-mcp-policy-")));
	server = await testServer({ admin: { folder: admin } }, context);
	pi = await (await server.host.get(Things, {}, context)).pi({}, context);
});

after(async () => {
	try {
		await server.close(context);
	} finally {
		await rm(admin, { recursive: true, force: true });
	}
});

/** A new MCP server in Pi at `transport`. */
async function serverAt(transport: { readonly kind: "http"; readonly url: string }): Promise<McpServerId> {
	const things = await server.host.get(Things, {}, context);
	const { thing } = await makeThing(
		things,
		McpServerKind,
		{ workspace: pi, name: `s${++made}`, input: { transport }, by: BY },
		context,
	);
	return thing as McpServerId;
}

/** The store, as server code holds it. */
const store = () => server.host.get(McpStore, {}, context);

/** Thing `thing`'s row as the judgements read it. */
const judged = async (thing: McpServerId) => (await server.host.get(Things, {}, context)).judgedRow({ thing }, context);

/** The policy's `allow` for MCP servers set to `urls` (none: no restriction), installed once the check reports it. */
async function allow(urls: readonly string[] | undefined): Promise<void> {
	const kinds = urls === undefined ? {} : { [McpServerKind.name]: { allow: urls.map((url) => ({ url })) } };
	await writeFile(join(admin, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });
	// `pi-roam config check` answers once every reporter reported the newest state: the store's policy among them.
	const { config } = (await server.host.registry(ServerRuntime, context)).value;
	const check = await config.check(within("the policy reported", context));
	const entries = check.files.find(({ name }) => name === "pi.json")?.entries ?? [];
	assert.equal(
		entries.some(({ reporter }) => reporter === "pi.things.policy"),
		urls !== undefined,
		"the policy's restriction reported as written",
	);
}

/** The message key a refusal carries. */
const keyOf = (error: { readonly details?: { readonly message?: { readonly key?: string } } }) =>
	error.details?.message?.key;

describe("a live transport change (`setTransport`)", () => {
	it("never makes a document: a server not made, or whose document is gone, is `gone`", async () => {
		const s = await store();
		const missing = ids.thing("missing", McpServerKind) as McpServerId;
		assert.equal(await s.setTransport({ server: missing, transport: A, writer: CALLER }, context), "gone");
		assert.equal(await s.servers.get(missing, context), undefined, "nothing made");
		const thing = await serverAt(A);
		await s.clear({ server: thing }, context);
		assert.equal(await s.setTransport({ server: thing, transport: B, writer: CALLER }, context), "gone");
		assert.equal(await s.servers.get(thing, context), undefined, "nothing made again");
	});

	it("writes nothing for the same transport, the keeper's at any generation included", async () => {
		const thing = await serverAt(A);
		const s = await store();
		assert.equal(await s.setToken({ server: thing, token: "t1", url: A.url }, context), true);
		const before = await s.servers.get(thing, context);
		const keeper = { kind: "keeper", keeper: mcpPlugin.name, file: "mcp.json", generation: 999 } as const;
		assert.equal(await s.setTransport({ server: thing, transport: A, writer: keeper }, context), "unchanged");
		assert.deepEqual(await s.servers.get(thing, context), before);
	});

	it("refuses the keeper's change decided from a file's state no longer current: the old address keeps its sign-in", async () => {
		const thing = await serverAt(A);
		const s = await store();
		await s.setToken({ server: thing, token: "t1", url: A.url }, context);
		const keeper = { kind: "keeper", keeper: mcpPlugin.name, file: "mcp.json", generation: 999 } as const;
		await assert.rejects(
			s.setTransport({ server: thing, transport: B, writer: keeper }, context),
			(error: object) => {
				assert.equal(keyOf(error), "staleConfig");
				return true;
			},
		);
		const kept = await s.servers.get(thing, context);
		assert.deepEqual([kept?.transport, kept?.token], [A, "t1"], "nothing written");
		const refused = await judged(thing);
		assert.deepEqual(
			[refused?.runsState, refused?.runs],
			[1, { kind: "url", url: A.url }],
			"its mark settled at the old address after the refused write",
		);
		assert.equal(await s.setTransport({ server: thing, transport: B, writer: CALLER }, context), "written");
		const moved = await s.servers.get(thing, context);
		assert.deepEqual([moved?.transport, moved?.token], [B, ""], "another address: signed out");
		assert.deepEqual((await judged(thing))?.runs, { kind: "url", url: B.url }, "settled at the new address");
	});

	it("leaves a pending make's document untouched: no live thing yet, `gone`", async () => {
		const s = await store();
		const pending = ids.thing("pending", McpServerKind) as McpServerId;
		// The document a make writes before its thing's row commits.
		await s.make({ server: pending, transport: A, source: "" }, context);
		assert.equal(
			await s.setTransport({ server: pending, transport: B, writer: CALLER }, context),
			"gone",
			"no live thing to change yet",
		);
		assert.deepEqual((await s.servers.get(pending, context))?.transport, A, "its document untouched");
	});

	it("is `gone` for a source request bound to a document made again since", async () => {
		const thing = await serverAt(A);
		const s = await store();
		assert.equal(
			await s.setTransport({ server: thing, transport: B, writer: CALLER, life: "an older life" }, context),
			"gone",
			"bound to the document it read",
		);
		assert.deepEqual((await s.servers.get(thing, context))?.transport, A, "nothing written");
	});

	it("leaves a healthy thing alone at a recovery: nothing marked", async () => {
		const thing = await serverAt(A);
		const blocks = await server.host.get(ThingBlocks, { thing, kind: McpServerKind.name }, context);
		const watch = await blocks.judged.watch(context);
		const told: unknown[] = [];
		watch.start(async (call) => void told.push(call));
		await (await store()).recover({ server: thing }, context);
		// A things write after the recovery: its commit is told after any the recovery made.
		await (await server.host.get(Things, {}, context)).markRuns({ thing }, context);
		await eventually(() => {
			if (told.length === 0) throw new Error("the mark after the recovery not told yet");
		});
		assert.equal(told.length, 1, "the recovery marked nothing: only the test's own mark was told");
		await watch.stop();
		blocks.release();
	});

	it("recovers a thing a change left marked from its document", async () => {
		const thing = await serverAt(A);
		await (await server.host.get(Things, {}, context)).markRuns({ thing }, context);
		assert.equal((await judged(thing))?.runsState, 2, "closed while marked");
		await (await store()).recover({ server: thing }, context);
		const row = await judged(thing);
		assert.deepEqual([row?.runsState, row?.runs], [1, { kind: "url", url: A.url }], "settled from its document");
	});
});

describe("device policy", () => {
	afterEach(() => allow(undefined));

	it("refuses a change to an address it doesn't allow: nothing written, the fact still the old address", async () => {
		const thing = await serverAt(A);
		await allow([A.url]);
		const blocks = await server.host.get(ThingBlocks, { thing, kind: McpServerKind.name }, context);
		const watch = await blocks.judged.watch(context);
		const told: unknown[] = [];
		watch.start(async (call) => void told.push(call));
		await assert.rejects(
			(await store()).setTransport({ server: thing, transport: B, writer: CALLER }, context),
			(error: object) => {
				assert.equal(keyOf(error), "policyNotAllowed");
				return true;
			},
			"refused by the policy",
		);
		assert.deepEqual((await (await store()).servers.get(thing, context))?.transport, A, "nothing written");
		const row = await judged(thing);
		assert.deepEqual([row?.runsState, row?.runs], [1, { kind: "url", url: A.url }], "settled at the old address");
		// A later write's commit is told after any the refused one made.
		await (await server.host.get(Things, {}, context)).markRuns({ thing }, context);
		await eventually(() => {
			if (told.length === 0) throw new Error("the later mark not told yet");
		});
		assert.equal(told.length, 1, "the refused change marked nothing");
		await watch.stop();
		blocks.release();
	});

	it("lets no connection run where it holds the server back, and lets it try again once relaxed", async () => {
		const thing = await serverAt(A);
		await allow([B.url]);
		const connection = await server.host.get(McpConnection, { server: thing }, context);
		const heldBack = (status: typeof connection.status.value) =>
			status.kind === "failed" && status.problem.details === "notAllowed";
		await until(connection.status, heldBack, within("held back by the policy", context));
		await allow(undefined);
		await until(connection.status, (status) => !heldBack(status), within("tried again once relaxed", context));
		connection.release();
	});

	it("selects no sign-in where it holds the server back", async () => {
		const thing = await serverAt(A);
		await allow([B.url]);
		await assert.rejects(
			(await store()).setToken({ server: thing, token: "t1", url: A.url }, context),
			{ code: "forbidden" },
			"refused where the policy holds it back",
		);
		assert.equal((await (await store()).servers.get(thing, context))?.token, "", "not selected");
	});
});

describe("a connection's attempts under device policy, against servers of the test's own", () => {
	/** Whether `status` is the policy's hold. */
	const heldBack = (status: McpStatus) => status.kind === "failed" && status.problem.details === "notAllowed";

	afterEach(() => allow(undefined));

	it("abandons a connect under way once the policy holds the server back, and connects anew once relaxed", async () => {
		const mcp = await httpMcp();
		try {
			// Connected, its listing held: the attempt is under way, not yet live.
			const release = mcp.stallListing();
			const thing = await serverAt({ kind: "http", url: mcp.url });
			const connection = await server.host.get(McpConnection, { server: thing }, context);
			await eventually(
				async () => mcp.connects(),
				(connects) => connects === 1,
			);
			await allow(["https://elsewhere.example/"]);
			await until(connection.status, heldBack, within("the attempt under way ended by the policy", context));
			release();
			await allow(undefined);
			await until(connection.tools, (tools) => tools.length > 0, within("listed once relaxed", context));
			assert.equal(mcp.connects(), 2, "a new connect once relaxed: the one under way was abandoned");
			connection.release();
		} finally {
			await mcp.close();
		}
	});

	it("runs no attempt captured at an address other than the one the thing's fact committed", async () => {
		const [a, b] = [await httpMcp(), await httpMcp()];
		try {
			await allow([a.url, b.url]);
			const thing = await serverAt({ kind: "http", url: a.url });
			// The fact committed B while the document still says A (as between a move's settle and its document reaching
			// the connection): both addresses allowed, only the comparison refuses A.
			const things = await server.host.get(Things, {}, context);
			const { token } = await things.markRuns({ thing }, context);
			const atB = { kind: "known", runs: { kind: "url", url: b.url } } as const;
			await things.settleRuns({ thing, token, current: atB }, context);
			const connection = await server.host.get(McpConnection, { server: thing }, context);
			await until(
				connection.status,
				(status) => status.kind === "failed",
				within("the attempt at A refused", context),
			);
			assert.deepEqual(connection.tools.value, [], "no tools listed");
			assert.equal(a.connects(), 0, "A never reached");
			connection.release();
		} finally {
			await a.close();
			await b.close();
		}
	});

	it("lists no tools of an attempt captured at an old address once the address moved to another allowed one", async () => {
		const a = await httpMcp();
		const b = await httpMcp({ more: [{ name: "only-b", description: "B's.", inputSchema: { type: "object" } }] });
		try {
			await allow([a.url, b.url]);
			const releaseA = a.stallListing();
			const thing = await serverAt({ kind: "http", url: a.url });
			const connection = await server.host.get(McpConnection, { server: thing }, context);
			await eventually(
				async () => a.connects(),
				(connects) => connects === 1,
			);
			const s = await store();
			assert.equal(
				await s.setTransport({ server: thing, transport: { kind: "http", url: b.url }, writer: CALLER }, context),
				"written",
			);
			await until(
				connection.tools,
				(tools) => tools.some(({ name }) => name === "only-b"),
				within("B's tools", context),
			);
			// A's held answer comes after B settled: its attempt captured A, so nothing of it is listed.
			releaseA();
			assert.equal(a.connects(), 1, "A never connected again");
			assert.deepEqual((await judged(thing))?.runs, { kind: "url", url: b.url }, "the thing runs B");
			connection.release();
		} finally {
			await a.close();
			await b.close();
		}
	});
});

describe("an older store at the next start", () => {
	/** Each older version's stored server at `url`, as that version wrote it (no sign-in). */
	const OLD: Readonly<Record<number, (url: string) => object>> = {
		1: (url) => ({ transport: { kind: "http", url } }),
		2: (url) => ({ transport: { kind: "http", url }, token: "", retired: [] }),
		3: (url) => ({ transport: { kind: "http", url }, source: "", token: "", retired: [] }),
		4: (url) => ({ transport: { kind: "http", url }, source: "", token: "", retired: [] }),
		5: (url) => ({ transport: { kind: "http", url }, alias: "", source: "", token: "", retired: [] }),
	};

	/**
	 * Leaves the stopped store at `dataDir` as an older version left it: server `server`'s document of version `version`
	 * at `url`, its thing's row unjudged (what the things table's version 3 reads an older row as).
	 */
	function leaveOlder(dataDir: string, server: McpServerId, version: number, url: string): void {
		using db = new DatabaseSync(join(dataDir, "server", "store.sqlite"));
		const { id } = db
			.prepare("SELECT id FROM chord_documents WHERE owner = ? AND key = ? AND retired_at IS NULL")
			.get(McpStore.name, server) as { id: number };
		db.prepare("UPDATE chord_documents SET version = ? WHERE id = ?").run(version, id);
		const { changes } = db
			.prepare("UPDATE chord_revisions SET version = ?, content = ? WHERE document_id = ?")
			.run(version, JSON.stringify(OLD[version]!(url)), id);
		assert.equal(changes, 1, "the document's one revision, a checkpoint");
		const { name } = db
			.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%:pi.things.things'")
			.get() as { name: string };
		const row = db
			.prepare(`UPDATE "${name}" SET runsState = 0, runs = NULL, runsMark = '' WHERE thing = ?`)
			.run(server);
		assert.equal(row.changes, 1, "the thing's row unjudged");
	}

	it("settles each server's row from its document of versions 1 to 5 through the activation pass", async () => {
		let t = await testServer({}, context);
		try {
			const things = await t.host.get(Things, {}, context);
			const home = await things.pi({}, context);
			const servers: [McpServerId, number, string][] = [];
			for (const version of [1, 2, 3, 4, 5]) {
				const url = `https://v${version}.example/mcp`;
				const { thing } = await makeThing(
					things,
					McpServerKind,
					{ workspace: home, name: `v${version}`, input: { transport: { kind: "http", url } }, by: BY },
					context,
				);
				servers.push([thing as McpServerId, version, url]);
			}
			await t.stop(context);
			for (const [server, version, url] of servers) leaveOlder(t.dataDir, server, version, url);
			t = await t.restart(context);
			const now = await t.host.get(Things, {}, context);
			const store = await t.host.get(McpStore, {}, context);
			for (const [server, version, url] of servers) {
				const row = await eventually(
					() => now.judgedRow({ thing: server }, context),
					(judged) => judged?.runsState === 1,
				);
				assert.deepEqual(row?.runs, { kind: "url", url }, `version ${version}'s server settled at its address`);
				assert.equal((await store.servers.get(server, context))?.life, LEGACY_LIFE, `version ${version}'s life`);
			}
		} finally {
			await t.close(context);
		}
	});
});
