// A store with its outbox on and a writer of one row per commit, as a session's store commits: for the backup
// plugin's tests (the uploader's, the paused outbox's, the store uploads') and the `pi-roam` command's restore cases.

import assert from "node:assert/strict";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	int,
	method,
	openStore,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
	Server,
	sqliteBackend,
} from "@earendil-works/pi-roam/v1";

const backupTestPlugin = plugin("backup-test");

/** A table the test writes: one row per commit. */
const Rows = backupTestPlugin.table("rows", { version: 1, columns: { n: int() }, key: ["n"] });

/** The object owning `Rows`: `add` commits one row. */
const Writer = backupTestPlugin.local("writer", { version: 1, params: {}, members: { add: method(int()) } });

/**
 * A store with its outbox on and a writer of `Rows`, with `more` facets beside it: `add` commits one row; `close`
 * closes the host and the store.
 */
export async function storeWithWriter(more: readonly PluginFacet<PiRoamPrincipal>[] = []) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context, { outbox: true });
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		store,
		onError: (error) => assert.fail(error.kind),
	});
	const writer = defineFacet((h) =>
		h.serve(Writer, (_params, self) => {
			const rows = self.table(Rows);
			return {
				add: async (n, ctx) =>
					self.tx(async (tx) => {
						tx.put(rows, { n });
						return null;
					}, ctx),
			};
		}),
	);
	await host.load([{ name: "backup-test", facet: writer }, ...more], context);
	const rows = await host.get(Writer, {}, context);
	return {
		host,
		store,
		add: async (n: number) => {
			await rows.add(n, context);
			return store.lastSeq;
		},
		close: async () => {
			await host.close(context);
			await store.close(context);
		},
	};
}
