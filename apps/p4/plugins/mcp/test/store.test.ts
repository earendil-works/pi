// The mcp plugin's store (`store.ts`): a store version 1 wrote opens with version 2, each server read as version 2
// stores it (its transport kept, no sign-in; a sign-in a build that never shipped kept at version 1 as `secret`,
// renamed), so a Pi that made MCP servers before their sign-in keeps them working.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	keyed,
	method,
	obj,
	openStore,
	type P4Principal,
	Server,
	type Static,
	sqliteBackend,
} from "@earendil-works/p4/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { McpServerId, McpServerKind } from "../contract.ts";
import { mcpPlugin } from "../plugin.ts";
import { McpStore, StoredV1, serveStore } from "../store.ts";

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

let path: string;

beforeEach(async () => {
	path = join(await mkdtemp(join(tmpdir(), "p4-mcp-store-")), "store.db");
});

afterEach(() => rm(join(path, ".."), { recursive: true, force: true }));

describe("an old store", () => {
	it("opens with version 2: each server's transport kept, with no sign-in (or its sign-in renamed)", async () => {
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
				assert.deepEqual(await store.servers.get(plain, context), { transport, token: "", retired: [] });
				assert.deepEqual(await store.servers.get(signed, context), {
					transport,
					token: "token-1",
					retired: ["token-0"],
				});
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
		await host.load([{ name: mcpPlugin.name, facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
