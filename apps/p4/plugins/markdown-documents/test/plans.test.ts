// The plans of the documents store's named query (testing.md rule 6), as SQLite runs it: `versions.ofDocument` (its
// first page and the page after a bookmark) reads the key and never sorts in a temporary B-tree.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	openStore,
	type P4Principal,
	Server,
	type Source,
	sqliteBackend,
} from "@earendil-works/p4/v1";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { ids, thingsStore } from "@earendil-works/p4/v1/testing";
import { assertPlans, pages, recorded } from "../../../test/things/plans.ts";
import { RUNTIME, THINGS } from "../../../test/things/world.ts";
import { DocumentKind } from "../contract.ts";
import documentsServer from "../server.ts";
import { DocumentsStore } from "../store.ts";

describe("the plans of the documents store's query", () => {
	it("read the key, and never sort", async () => {
		const recording = recorded(/documents\.store:/);
		const store = await openStore(sqliteBackend(new NodeSqliteDatabase(recording.database)), context);
		const host = createHost<P4Principal>({
			address: Server(),
			principal: { kind: "server" },
			store,
			onError: (e) => assert.fail(e.kind),
		});
		try {
			await host.load([THINGS, RUNTIME, { name: "pi.markdown-documents", facet: documentsServer }], context);
			const { pi } = await thingsStore(host, context);
			const by: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
			const { thing: document } = await makeThing(
				await host.get(Things, {}, context),
				DocumentKind,
				{ name: "d", workspace: pi, input: { markdown: "a" }, by },
				context,
			);
			const documentsStore = await host.get(DocumentsStore, {}, context);
			await documentsStore.write({ document, markdown: "b" }, context);
			await assertPlans(recording, [
				["versions.ofDocument", pages(documentsStore.versions.ofDocument, { document }), undefined],
			]);
		} finally {
			await host.close(context);
			await store.close(context);
		}
	});
});
