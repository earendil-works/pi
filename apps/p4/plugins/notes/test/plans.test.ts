// The plans of the notes store's named queries (testing.md rule 6), as SQLite runs them: `notes.ofNotebook` in either
// order searches `by_time` (its first page and the page after a bookmark), `orders.ofNotebook` reads the key; none
// sorts in a temporary B-tree.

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
import { NotesKind } from "../contract.ts";
import notesServer from "../server.ts";
import { NotesStore } from "../store.ts";

describe("the plans of the notes store's queries", () => {
	it("search their index or the key, and never sort", async () => {
		const recording = recorded(/notes\.store:/);
		const store = await openStore(sqliteBackend(new NodeSqliteDatabase(recording.database)), context);
		const host = createHost<P4Principal>({
			address: Server(),
			principal: { kind: "server" },
			store,
			onError: (e) => assert.fail(e.kind),
		});
		try {
			await host.load([THINGS, RUNTIME, { name: "pi.notes", facet: notesServer }], context);
			const { pi } = await thingsStore(host, context);
			const by: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
			const { thing: notebook } = await makeThing(
				await host.get(Things, {}, context),
				NotesKind,
				{ name: "n", workspace: pi, input: { text: "a" }, by },
				context,
			);
			const notes = await host.get(NotesStore, {}, context);
			await notes.add({ notebook, text: "b", author: { kind: "server" } }, context);
			await notes.setOrder({ notebook, order: "oldest" }, context);
			await assertPlans(recording, [
				[
					"notes.ofNotebook newest",
					pages(notes.notes.ofNotebook, { notebook, order: "newest" }),
					"pi.notes.store:pi.notes.rows:by_time",
				],
				[
					"notes.ofNotebook oldest",
					pages(notes.notes.ofNotebook, { notebook, order: "oldest" }),
					"pi.notes.store:pi.notes.rows:by_time",
				],
				["orders.ofNotebook", first(notes.orders.ofNotebook, { notebook }), undefined],
			]);
		} finally {
			await host.close(context);
			await store.close(context);
		}
	});
});
