// The mcp plugin's store (`store.ts`): a make gives a server a life of its own (not the initial document's
// `LEGACY_LIFE`), and a stdio server's folder is stored in either system's spelling (a Windows one too). Its live
// transport changes are tested with device policy (`policy.test.ts`).

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Host,
	openStore,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { RUNTIME, THINGS } from "../../../test/things/world.ts";
import { McpServerKind } from "../contract.ts";
import { mcpPlugin } from "../plugin.ts";
import { LEGACY_LIFE, McpStore, serveStore } from "../store.ts";

let path: string;

beforeEach(async () => {
	path = join(await mkdtemp(join(tmpdir(), "pi-roam-mcp-store-")), "store.db");
});

afterEach(() => rm(join(path, ".."), { recursive: true, force: true }));

describe("a server's document", () => {
	it("gets a life of its own at its make, and keeps a Windows folder as written", async () => {
		await on(async (host) => {
			const store = await host.get(McpStore, {}, context);
			const server = ids.thing("windows", McpServerKind);
			const transport = {
				kind: "stdio" as const,
				command: "npx",
				args: ["-y", "x"],
				folder: ids.folder("C:\\Users\\anna"),
			};
			await store.make({ server, transport, source: "" }, context);
			const stored = await store.servers.get(server, context);
			assert.deepEqual(stored?.transport, transport);
			assert.ok(stored !== undefined && stored.life !== LEGACY_LIFE, "a make's own life");
		});
	});
});

/** A host on the store file at `path` with the store served, for `work`; closed after it. */
async function on(work: (host: Host<PiRoamPrincipal>) => Promise<void>): Promise<void> {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		// The runtime's config files: `McpStore` fences its keeper's writes by this Pi's mcp.json.
		// The things layer: the store holds the things whose facts it settles.
		const facet = defineFacet((h) => serveStore(h));
		await host.load([RUNTIME, THINGS, { name: mcpPlugin.name, facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
