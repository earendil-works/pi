// Pages within one key (ERNDL-1406): a read whose condition fixes the order's leading column (`eq(l.workspace, W)` in
// key order `(workspace, thing)`) continues each page from its cursor by a seek within that key, so every page costs
// its own rows, however deep into the key it is. Chord writes the cursor without the column the condition fixes
// (`thing > ?` within `workspace = ?`), puts it before the condition (so it beats a range such as a `prefix` on the
// same column), and reads a page over a list of keys as arms (the cursor's key past it, then the listed keys after
// it). Nothing changes for the code: these are the same `tx.page` and `tx.rows` calls.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/98-pages-within-a-key.ts
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { arr, int, local, method, obj, opt, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet } from "../../src/host/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { defineTable, eq, inArray, openStore, query, sqliteBackend } from "../../src/store/index.ts";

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
		fill: method(obj({ workspace: str(), things: int() })),
		page: method(obj({ workspace: str(), after: opt(str()) }), obj({ things: arr(str()), next: opt(str()) })),
		count: method(obj({ workspaces: arr(str()) }), int()),
	},
});

const plugin = defineFacet((h) => {
	h.serve(Board, (_, self) => {
		const links = self.table(Links);
		return {
			fill: async ({ workspace, things }, ctx) => {
				await self.tx((tx) => {
					for (let at = 0; at < things; at++)
						tx.put(links, { workspace, thing: `t${String(at).padStart(5, "0")}` });
				}, ctx);
				return null;
			},
			// 2. One page of a workspace's things; its cursor continues within the workspace by a seek.
			page: async ({ workspace, after }, ctx) =>
				await self.tx(async (tx) => {
					const q = query(Links).where((l) => eq(l.workspace, workspace));
					const page = await tx.page(links, q, 1_000, after === undefined ? {} : { after });
					const things = page.items.map((link) => link.thing);
					return page.next === undefined ? { things } : { things, next: page.next };
				}, ctx),
			// 3. Every row of several workspaces: pages over the list read in arms.
			count: async ({ workspaces }, ctx) =>
				await self.tx(async (tx) => {
					let rows = 0;
					for await (const _ of tx.rows(
						links,
						query(Links).where((l) => inArray(l.workspace, workspaces)),
					))
						rows++;
					return rows;
				}, ctx),
		};
	});
});

const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
const host = createHost({ store, onError: console.error });
await host.load([{ name: "example", facet: plugin }], context);
const board = await host.get(Board, {}, context);

// 4. A workspace with 5,000 things beside two small ones; page through it, then count all three.
await board.fill({ workspace: "garden", things: 5_000 }, context);
await board.fill({ workspace: "house", things: 3 }, context);
await board.fill({ workspace: "shed", things: 2 }, context);
let after: string | undefined;
let pages = 0;
let last = "";
do {
	const page = await board.page({ workspace: "garden", ...(after === undefined ? {} : { after }) }, context);
	pages++;
	last = page.things.at(-1) ?? last;
	after = page.next;
} while (after !== undefined);
console.log(`garden: ${pages} pages, the last thing ${last}`);
console.log(`garden, house and shed: ${await board.count({ workspaces: ["garden", "house", "shed"] }, context)} rows`);

await host.close(context);
await store.close(context);
