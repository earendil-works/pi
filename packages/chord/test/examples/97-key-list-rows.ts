// A read naming many keys (ERNDL-1403): `tx.rows` over `inArray(column, keys)` reads every matching row in the
// query's order, a page at a time, and each page binds the whole list again. So `rows()` reads pages of as many rows
// as the list names (100 at least): 1,000 keys of 3 rows each are 3 pages, the list bound 3 times, not 30 pages of 100
// binding it 30 times. Hand it the whole list: slicing it into chunks to save binding work is no longer needed, and
// chunks would give up the query's order. The price is the prefetch: a page reads its rows before the first is
// yielded; a caller wanting smaller pages reads `tx.page` with its own limit (and binds the list per page).
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/97-key-list-rows.ts
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { arr, int, local, method, obj, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet } from "../../src/host/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { defineTable, inArray, openStore, query, sqliteBackend } from "../../src/store/index.ts";

// 1. What is linked into each workspace, keyed by workspace first.
const Links = defineTable("links", {
	version: 1,
	columns: { workspace: str(), thing: str() },
	key: ["workspace", "thing"],
});

const Board = local("example.board", {
	version: 1,
	params: {},
	members: {
		fill: method(obj({ workspaces: int() })),
		linkedIn: method(obj({ workspaces: arr(str()) }), obj({ rows: int(), first: str(), last: str() })),
	},
});

const plugin = defineFacet((h) => {
	h.serve(Board, (_, self) => {
		const links = self.table(Links);
		return {
			fill: async ({ workspaces }, ctx) => {
				await self.tx((tx) => {
					for (let at = 0; at < workspaces; at++) {
						for (const thing of ["board", "notes", "tasks"])
							tx.put(links, { workspace: workspaceKey(at), thing });
					}
				}, ctx);
				return null;
			},
			// 2. One read for the whole list: pages of `workspaces.length` rows, in key order.
			linkedIn: async ({ workspaces }, ctx) =>
				await self.tx(async (tx) => {
					const found: string[] = [];
					for await (const link of tx.rows(
						links,
						query(Links).where((l) => inArray(l.workspace, workspaces)),
					))
						found.push(`${link.workspace}/${link.thing}`);
					return { rows: found.length, first: found[0] ?? "", last: found.at(-1) ?? "" };
				}, ctx),
		};
	});
});

function workspaceKey(at: number): string {
	return `w${String(at).padStart(4, "0")}`;
}

const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
const host = createHost({ store, onError: console.error });
await host.load([{ name: "example", facet: plugin }], context);
const board = await host.get(Board, {}, context);

// 3. 2,000 workspaces; read the links of the first 1,000 (named in reverse: the rows still come in key order). The
// read takes 3 pages of 1,000 rows, binding the list of 1,000 keys 3 times (in pages of 100: 30 pages, 30 times).
await board.fill({ workspaces: 2_000 }, context);
const named = Array.from({ length: 1_000 }, (_, at) => workspaceKey(999 - at));
const { rows, first, last } = await board.linkedIn({ workspaces: named }, context);
console.log(`${rows} links of ${named.length} workspaces, from ${first} to ${last}`);

await host.close(context);
await store.close(context);
