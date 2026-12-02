// A store for the backup worker's tests: its outbox on, and a writer of one row per commit, as a session's store
// commits. Shared by the uploader's and the paused outbox's tests.

import assert from "node:assert/strict";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	defineTable,
	int,
	local,
	method,
	openStore,
	type P3Principal,
	Server,
	sqliteBackend,
} from "@earendil-works/p3/v1";

/** A table the test writes: one row per commit. */
const Rows = defineTable("backup-test.rows", { version: 1, columns: { n: int() }, key: ["n"] });

/** The object owning `Rows`: `add` commits one row. */
const Writer = local("backup-test.writer", { version: 1, params: {}, members: { add: method(int()) } });

/** A store with its outbox on and a writer of `Rows`: `add` commits one row; `close` closes both. */
export async function storeWithWriter() {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context, { outbox: true });
	const host = createHost<P3Principal>({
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
	await host.load([{ name: "backup-test", facet: writer }], context);
	const rows = await host.get(Writer, {}, context);
	return {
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
