// The mcp plugin's store (`store.ts`): a make gives a server a life of its own (not the initial document's
// `LEGACY_LIFE`), and a stdio server's folder is stored in either system's spelling (a Windows one too); servers
// version 1 wrote read as signed in to as Pi, their sign-in kept. Its live transport changes are tested with device
// policy (`policy.test.ts`).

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
	lit,
	method,
	nul,
	obj,
	openStore,
	opt,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
	str,
	union,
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

/** Version 1's document, as its release declared it: no client of the person's own. */
const ServersV1 = mcpPlugin.document("servers", {
	schema: obj({
		transport: union([
			obj({ kind: lit("http"), url: str() }),
			obj({ kind: lit("stdio"), command: str(), args: arr(str()), folder: opt(FolderColumn) }),
			nul(),
		]),
		alias: str(),
		source: str(),
		token: str(),
		retired: arr(str()),
		life: str(),
	}),
	version: 1,
	keyed: true,
	persist: true,
	initial: () => ({ transport: null, alias: "", source: "", token: "", retired: [], life: LEGACY_LIFE }),
	checkpointWhen: () => true,
});

/** An object of the store's own name, so its document is the same one, writing as version 1 did. */
const OldStore = mcpPlugin.local("store", {
	version: 1,
	params: {},
	members: { write: method(obj({ server: str(), url: str(), token: str() })) },
});

const oldFacet = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const servers = self.document(ServersV1);
		return {
			write: async ({ server, url, token }, ctx) => {
				await servers.change(
					server,
					(draft) => {
						Object.assign(draft, { transport: { kind: "http", url }, alias: "a", token, life: "l1" });
					},
					ctx,
				);
				return null;
			},
		};
	});
});

describe("a server's document", () => {
	it("reads what version 1 wrote: no client of the person's own, its sign-in kept", async () => {
		const server = ids.thing("old", McpServerKind);
		await on(async (host) => {
			const old = await host.get(OldStore, {}, context);
			await old.write({ server, url: "https://a.example/mcp", token: "t1" }, context);
		}, oldFacet);
		await on(async (host) => {
			const store = await host.get(McpStore, {}, context);
			assert.deepEqual(await store.servers.get(server, context), {
				transport: { kind: "http", url: "https://a.example/mcp" },
				alias: "a",
				source: "",
				token: "t1",
				clientSecretToken: "",
				retired: [],
				life: "l1",
			});
		});
	});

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
			await store.make({ server, transport, source: "", clientSecretToken: "" }, context);
			const stored = await store.servers.get(server, context);
			assert.deepEqual(stored?.transport, transport);
			assert.ok(stored !== undefined && stored.life !== LEGACY_LIFE, "a make's own life");
		});
	});
});

/** A host on the store file at `path` with `facet` (by default the store), for `work`; closed after it. */
async function on(
	work: (host: Host<PiRoamPrincipal>) => Promise<void>,
	facet: Facet<PiRoamPrincipal> = defineFacet((h) => serveStore(h)),
): Promise<void> {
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
		await host.load([RUNTIME, THINGS, { name: mcpPlugin.name, facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
