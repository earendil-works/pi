// The plans of the HTML pages store's named queries (testing.md rule 6), as SQLite runs them: `versions.ofPage` (its
// first page and the page after a bookmark) and `errors.ofPage` read the key; neither sorts in a temporary B-tree.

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
import { assertPlans, first, pages, recorded } from "../../../test/things/plans.ts";
import { RUNTIME, THINGS } from "../../../test/things/world.ts";
import { HtmlPagesKind } from "../contract.ts";
import pagesServer from "../server.ts";
import { HtmlPagesStore } from "../store.ts";

describe("the plans of the HTML pages store's queries", () => {
	it("read the key, and never sort", async () => {
		const recording = recorded(/pages\.store:/);
		const store = await openStore(sqliteBackend(new NodeSqliteDatabase(recording.database)), context);
		const host = createHost<P4Principal>({
			address: Server(),
			principal: { kind: "server" },
			store,
			onError: (e) => assert.fail(e.kind),
		});
		try {
			await host.load([THINGS, RUNTIME, { name: "pi.html-pages", facet: pagesServer }], context);
			const { pi } = await thingsStore(host, context);
			const by: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
			const { thing: page } = await makeThing(
				await host.get(Things, {}, context),
				HtmlPagesKind,
				{ name: "p", workspace: pi, input: { html: "<p>a</p>" }, by },
				context,
			);
			const pagesStore = await host.get(HtmlPagesStore, {}, context);
			await pagesStore.write({ page, html: "<p>b</p>" }, context);
			await pagesStore.report(
				{
					page,
					version: 2,
					errors: [{ kind: "console", text: "e" }],
					by: { kind: "server" },
					name: "",
					writes: false,
				},
				context,
			);
			await assertPlans(recording, [
				["versions.ofPage", pages(pagesStore.versions.ofPage, { page }), undefined],
				["errors.ofPage", first(pagesStore.errors.ofPage, { page }), undefined],
			]);
		} finally {
			await host.close(context);
			await store.close(context);
		}
	});
});
