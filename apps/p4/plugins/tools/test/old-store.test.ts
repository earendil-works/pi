// The coding tools' store over a store its version 1 wrote (data.md, "The test every change needs"): a thing's row of
// `pi.tools.coding` version 1 reads at version 2 with its switches as they were and Durable's limits as its values
// (its writes check the policy's locks, the things plugin's: the server tests write).

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import {
	arr,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	method,
	obj,
	openStore,
	type P4Principal,
	Server,
	sqliteBackend,
	str,
} from "@earendil-works/p4/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { PolicySnapshots } from "../../../src/things/contract.server.ts";
import { CodingToolsId, CodingToolsKind, DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES } from "../contract.ts";
import { toolsPlugin } from "../plugin.ts";
import { CodingToolsStore, RowsV1, serveCodingToolsStore } from "../server.ts";

/** Version 1 writes through an object of the store's own name, so the table is the same one. */
const OldStore = toolsPlugin.local("coding-store", {
	version: 1,
	params: {},
	members: { put: method(obj({ codingTools: CodingToolsId, disabled: arr(str({ max: 64 })) })) },
});

/** The old store's server facet: writes a thing's row as version 1 did. */
const oldFacet = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const rows = self.table(RowsV1);
		return {
			put: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, row);
					return null;
				}, ctx),
		};
	});
});

const dirs: string[] = [];

after(async () => {
	for (const dir of dirs) await rm(dir, { recursive: true, force: true });
});

describe("a version 1 store", () => {
	it("reads a thing's row at version 2 with its switches and Durable's limits", async () => {
		const dir = await mkdtemp(join(tmpdir(), "tools-"));
		dirs.push(dir);
		const path = join(dir, "store.db");
		const codingTools = ids.thing("t", CodingToolsKind);
		await on(path, oldFacet, async (host) => {
			await (await host.get(OldStore, {}, context)).put({ codingTools, disabled: ["bash"] }, context);
		});
		await on(
			path,
			defineFacet((host) => serveCodingToolsStore(host)),
			async (host) => {
				const store = await host.get(CodingToolsStore, {}, context);
				assert.deepEqual(
					{
						disabled: (await store.disabled.ofCodingTools.page({ codingTools }, 1, context)).items[0],
						values: (await store.values.ofCodingTools.page({ codingTools }, 1, context)).items[0],
					},
					{ disabled: ["bash"], values: { maxLines: DEFAULT_MAX_LINES, maxBytes: DEFAULT_MAX_BYTES } },
				);
			},
		);
	});
});

/** A server host on the store at `path` with `facet` loaded, for `work`; closed after it. */
async function on(path: string, facet: Facet<P4Principal>, work: (host: Host<P4Principal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<P4Principal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		// The store reads the policy's snapshot (its writes check the locks): a registry of the things plugin's, served by
		// a plugin of that name, here one serving nothing else.
		await host.load(
			[
				{
					name: "pi.things",
					facet: defineFacet((h) => h.serve(PolicySnapshots, { compose: ([first]) => first?.value })),
				},
				{ name: "pi.tools", facet },
			],
			context,
		);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
