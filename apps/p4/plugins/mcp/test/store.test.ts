// The mcp plugin's store (`store.ts`): a store version 1, 2, 3 or 4 wrote opens with version 5, each server read as
// version 5 stores it (its transport kept, its alias its name's, no source before version 3; version 1's with no
// sign-in, or a sign-in a build that never shipped kept at version 1 as `secret`, renamed; version 3's folder, POSIX
// only then, as written; version 4's Windows folder as written), so a Pi that made MCP servers before keeps them
// working; version 4 and later store a Windows folder too.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	arr,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	FolderColumn,
	type Host,
	keyed,
	lit,
	method,
	nul,
	obj,
	openStore,
	opt,
	type P4Principal,
	Server,
	type Static,
	sqliteBackend,
	str,
	union,
} from "@earendil-works/p4/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { McpServerId, McpServerKind } from "../contract.ts";
import { mcpPlugin } from "../plugin.ts";
import { McpStore, serveStore } from "../store.ts";
import { CONFIG_RUNTIME } from "./config-stand-in.ts";

/** A transport as versions 1 to 3 stored it: a stdio server's folder POSIX only. */
const TransportV3 = union([
	obj({ kind: lit("http"), url: str() }),
	obj({
		kind: lit("stdio"),
		command: str(),
		args: arr(str()),
		folder: opt(str({ min: 1, max: 4096, pattern: "^/" })),
	}),
	nul(),
]);

/** Version 1's stored server, as version 1 declared it (frozen here: the store's own is the current one's). */
const StoredV1 = obj({ transport: TransportV3, secret: opt(str()), retired: opt(arr(str())) });

/** Version 2's stored server, as version 2 declared it: no source. */
const StoredV2 = obj({ transport: TransportV3, token: str(), retired: arr(str()) });

/** Version 1 of the servers' document, as version 1 declared it. */
const ServersV1 = mcpPlugin.document("servers", {
	schema: StoredV1,
	version: 1,
	keyed: true,
	persist: true,
	initial: (): Static<typeof StoredV1> => ({ transport: null }),
	checkpointWhen: () => true,
});

/** Version 1's store, of the store's own name, writing a server as version 1 did. */
const OldStore = mcpPlugin.local("store", {
	version: 1,
	params: {},
	members: { servers: keyed(StoredV1), set: method(obj({ server: McpServerId, value: StoredV1 })) },
});

/** Version 1's store facet. */
const oldFacet = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const servers = self.document(ServersV1);
		return {
			servers,
			set: async ({ server, value }, ctx) => {
				await servers.change(server, (draft) => Object.assign(draft, value), ctx);
				return null;
			},
		};
	});
});

/** Version 2 of the servers' document, as version 2 declared it. */
const ServersV2 = mcpPlugin.document("servers", {
	schema: StoredV2,
	version: 2,
	keyed: true,
	persist: true,
	initial: (): Static<typeof StoredV2> => ({ transport: null, token: "", retired: [] }),
	checkpointWhen: () => true,
});

/** Version 2's store, writing a server as version 2 did. */
const OldStoreV2 = mcpPlugin.local("store", {
	version: 2,
	params: {},
	members: { servers: keyed(StoredV2), set: method(obj({ server: McpServerId, value: StoredV2 })) },
});

/** Version 2's store facet. */
const oldFacetV2 = defineFacet((host) => {
	host.serve(OldStoreV2, (_params, self) => {
		const servers = self.document(ServersV2);
		return {
			servers,
			set: async ({ server, value }, ctx) => {
				await servers.change(server, (draft) => Object.assign(draft, value), ctx);
				return null;
			},
		};
	});
});

/** Version 3 of the servers' document, as version 3 declared it: a stdio server's folder POSIX only. */
const StoredV3 = obj({ transport: TransportV3, source: str(), token: str(), retired: arr(str()) });
const ServersV3 = mcpPlugin.document("servers", {
	schema: StoredV3,
	version: 3,
	keyed: true,
	persist: true,
	initial: (): Static<typeof StoredV3> => ({ transport: null, source: "", token: "", retired: [] }),
	checkpointWhen: () => true,
});

/** Version 3's store, writing a server as version 3 did. */
const OldStoreV3 = mcpPlugin.local("store", {
	version: 3,
	params: {},
	members: { servers: keyed(StoredV3), set: method(obj({ server: McpServerId, value: StoredV3 })) },
});

/** Version 3's store facet. */
const oldFacetV3 = defineFacet((host) => {
	host.serve(OldStoreV3, (_params, self) => {
		const servers = self.document(ServersV3);
		return {
			servers,
			set: async ({ server, value }, ctx) => {
				await servers.change(server, (draft) => Object.assign(draft, value), ctx);
				return null;
			},
		};
	});
});

/** Version 4 of the servers' document, as version 4 declared it: a folder in either system's spelling, no alias. */
const StoredV4 = obj({
	transport: union([
		obj({ kind: lit("http"), url: str() }),
		obj({ kind: lit("stdio"), command: str(), args: arr(str()), folder: opt(FolderColumn) }),
		nul(),
	]),
	source: str(),
	token: str(),
	retired: arr(str()),
});
const ServersV4 = mcpPlugin.document("servers", {
	schema: StoredV4,
	version: 4,
	keyed: true,
	persist: true,
	initial: (): Static<typeof StoredV4> => ({ transport: null, source: "", token: "", retired: [] }),
	checkpointWhen: () => true,
});

/** Version 4's store (the store's version 5), writing a server as version 4 did. */
const OldStoreV4 = mcpPlugin.local("store", {
	version: 5,
	params: {},
	members: { servers: keyed(StoredV4), set: method(obj({ server: McpServerId, value: StoredV4 })) },
});

/** Version 4's store facet. */
const oldFacetV4 = defineFacet((host) => {
	host.serve(OldStoreV4, (_params, self) => {
		const servers = self.document(ServersV4);
		return {
			servers,
			set: async ({ server, value }, ctx) => {
				await servers.change(server, (draft) => Object.assign(draft, value), ctx);
				return null;
			},
		};
	});
});

let path: string;

beforeEach(async () => {
	path = join(await mkdtemp(join(tmpdir(), "p4-mcp-store-")), "store.db");
});

afterEach(() => rm(join(path, ".."), { recursive: true, force: true }));

describe("an old store", () => {
	it("version 1's opens with version 5: each server's transport kept, with no sign-in (or its sign-in renamed), no source", async () => {
		const plain = ids.thing("plain", McpServerKind);
		const signed = ids.thing("signed", McpServerKind);
		const transport = { kind: "http" as const, url: "https://mcp.acme.dev/mcp" };
		await on(oldFacet, async (host) => {
			const old = await host.get(OldStore, {}, context);
			await old.set({ server: plain, value: { transport } }, context);
			await old.set({ server: signed, value: { transport, secret: "token-1", retired: ["token-0"] } }, context);
		});
		await on(
			defineFacet((host) => serveStore(host)),
			async (host) => {
				const store = await host.get(McpStore, {}, context);
				assert.deepEqual(await store.servers.get(plain, context), {
					transport,
					alias: "",
					source: "",
					token: "",
					retired: [],
				});
				assert.deepEqual(await store.servers.get(signed, context), {
					transport,
					alias: "",
					source: "",
					token: "token-1",
					retired: ["token-0"],
				});
			},
		);
	});
});

describe("a version 2 store", () => {
	it("opens with version 5: each server kept, with no source, its alias its name's", async () => {
		const signed = ids.thing("signed", McpServerKind);
		const value = { transport: { kind: "http" as const, url: "https://mcp.acme.dev/mcp" }, token: "t", retired: [] };
		await on(oldFacetV2, async (host) => {
			await (await host.get(OldStoreV2, {}, context)).set({ server: signed, value }, context);
		});
		await on(
			defineFacet((host) => serveStore(host)),
			async (host) => {
				const store = await host.get(McpStore, {}, context);
				assert.deepEqual(await store.servers.get(signed, context), { ...value, alias: "", source: "" });
			},
		);
	});
});

describe("a version 3 store", () => {
	it("opens with version 5: a server's POSIX folder kept, its alias its name's, and a Windows folder stored beside it", async () => {
		const posix = ids.thing("posix", McpServerKind);
		const windows = ids.thing("windows", McpServerKind);
		const stdio = { kind: "stdio" as const, command: "npx", args: ["-y", "srv"] };
		const value = { transport: { ...stdio, folder: "/home/ann/tools" }, source: "", token: "", retired: [] };
		await on(oldFacetV3, async (host) => {
			await (await host.get(OldStoreV3, {}, context)).set({ server: posix, value }, context);
		});
		await on(
			defineFacet((host) => serveStore(host)),
			async (host) => {
				const store = await host.get(McpStore, {}, context);
				assert.deepEqual(await store.servers.get(posix, context), { ...value, alias: "" });
				const transport = { ...stdio, folder: ids.folder("C:\\Users\\ann\\tools") };
				await store.make({ server: windows, transport, source: "" }, context);
				assert.deepEqual((await store.servers.get(windows, context))?.transport, transport);
			},
		);
	});
});

describe("a version 4 store", () => {
	it("opens with version 5: each server kept with its source, sign-in and Windows folder, its alias its name's", async () => {
		const server = ids.thing("windows", McpServerKind);
		const transport = {
			kind: "stdio" as const,
			command: "npx",
			args: ["srv"],
			folder: ids.folder("C:\\Users\\ann\\tools"),
		};
		const value = { transport, source: "radius", token: "t", retired: ["r"] };
		await on(oldFacetV4, async (host) => {
			await (await host.get(OldStoreV4, {}, context)).set({ server, value }, context);
		});
		await on(
			defineFacet((host) => serveStore(host)),
			async (host) => {
				const store = await host.get(McpStore, {}, context);
				assert.deepEqual(await store.servers.get(server, context), { ...value, alias: "" });
			},
		);
	});
});

describe("a live transport change (`setTransport`)", () => {
	const server = ids.thing("linear", McpServerKind);
	const A = { kind: "http" as const, url: "https://a.example/mcp" };
	const B = { kind: "http" as const, url: "https://b.example/mcp" };
	/** The keeper of this Pi's mcp.json at generation `generation` (the stand-in's current one is 1). */
	const keeper = (generation: number) =>
		({ kind: "keeper", keeper: mcpPlugin.name, file: "mcp.json", generation }) as const;

	it("never makes a document: a server not made, or gone, is `gone`", async () => {
		await on(
			defineFacet((host) => serveStore(host)),
			async (host) => {
				const store = await host.get(McpStore, {}, context);
				assert.equal(
					await store.setTransport({ server, transport: A, writer: { kind: "caller" } }, context),
					"gone",
				);
				assert.equal(await store.servers.get(server, context), undefined, "nothing made");
			},
		);
	});

	it("writes nothing for the same transport, the keeper's at any generation included", async () => {
		await on(
			defineFacet((host) => serveStore(host)),
			async (host) => {
				const store = await host.get(McpStore, {}, context);
				await store.make({ server, transport: A, source: "" }, context);
				assert.equal(await store.setToken({ server, token: "t1", url: A.url }, context), true);
				const before = await store.servers.get(server, context);
				assert.equal(await store.setTransport({ server, transport: A, writer: keeper(7) }, context), "unchanged");
				assert.deepEqual(await store.servers.get(server, context), before);
			},
		);
	});

	it("refuses the keeper's change decided from a file's state no longer current: the old address keeps its sign-in", async () => {
		await on(
			defineFacet((host) => serveStore(host)),
			async (host) => {
				const store = await host.get(McpStore, {}, context);
				await store.make({ server, transport: A, source: "" }, context);
				await store.setToken({ server, token: "t1", url: A.url }, context);
				await assert.rejects(
					store.setTransport({ server, transport: B, writer: keeper(2) }, context),
					(error: { readonly details?: { readonly message?: { readonly key?: string } } }) =>
						error.details?.message?.key === "staleConfig",
				);
				const kept = await store.servers.get(server, context);
				assert.deepEqual([kept?.transport, kept?.token], [A, "t1"], "nothing written");
				assert.equal(await store.setTransport({ server, transport: B, writer: keeper(1) }, context), "written");
				const moved = await store.servers.get(server, context);
				assert.deepEqual(
					[moved?.transport, moved?.token, moved?.retired],
					[B, "", ["t1"]],
					"another address: signed out",
				);
			},
		);
	});
});

/** A host on the store file at `path` with `facet` loaded, for `work`; closed after it. */
async function on(facet: Facet<P4Principal>, work: (host: Host<P4Principal>) => Promise<void>): Promise<void> {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<P4Principal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		// The runtime's config files: `McpStore` fences its keeper's writes by this Pi's mcp.json.
		await host.load([CONFIG_RUNTIME, { name: mcpPlugin.name, facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
