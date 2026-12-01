// Cached tables (ERNDL-1354): a store keeps a table's rows in memory with `self.cache(table, spec)`, filed in declared
// indexes (`byEq` on the row's own columns, `byPrefix` for paths) and ordered indexes, read synchronously anywhere on
// its host. Nobody reports what a write changed: the commit step reads every changed row back by key and the cache
// adopts it after `COMMIT`, a bulk `updateWhere` included. Another plugin reads the store's caches through a `cached`
// member, inside a step check: the permission and the write it permits are one decision.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/90-cached-tables.ts
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { byEq, byPrefix, cached, cachedFacts, int, local, method, obj, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet, type StoreSelf } from "../../src/host/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { defineTable, openStore, prefix, replacePrefix, sqliteBackend, type Table } from "../../src/store/index.ts";

// 1. A table of links: where a thing appears. Each index a cache declares mirrors a table index (Chord checks it).
const Links = defineTable("links", {
	version: 1,
	columns: { workspace: str(), thing: str(), path: str(), sort: int() },
	key: ["workspace", "thing"],
	indexes: { by_thing: ["thing"], by_path: ["path"], by_sort: ["workspace", "sort"] },
});

// 2. The facts other plugins may read: the links, by the schema of their rows, their key and the index they may read
// (the store's cache must have it, of this form; the contract's fingerprint holds it).
const LinkFacts = cachedFacts({
	links: {
		row: obj({ workspace: str(), thing: str(), path: str(), sort: int() }),
		key: ["workspace", "thing"],
		indexes: { here: byEq("workspace") },
	},
});

const LinkStore = local("example.links", {
	version: 1,
	params: {},
	members: {
		facts: cached(LinkFacts),
		link: method(obj({ workspace: str(), thing: str(), path: str(), sort: int() })),
		move: method(obj({ from: str(), to: str() })),
	},
});

// 3. Another plugin's notes: a note is written only into a workspace that has links, checked in the commit step.
const Notes = defineTable("notes", { version: 1, columns: { id: str(), workspace: str() }, key: ["id"] });
const Notebook = local("example.notebook", {
	version: 1,
	params: {},
	members: { write: method(obj({ id: str(), workspace: str() }), str()) },
});

// 4. The store's cache: the links in one workspace, where a thing is linked, every link under a path, and a workspace's
// links in their order. Loaded before the store goes live; synchronous reads from then on.
function cacheLinks(self: StoreSelf, table: Table<LinkColumns, readonly ["workspace", "thing"]>) {
	return self.cache(table, {
		indexes: { here: byEq("workspace"), byThing: byEq("thing"), under: byPrefix("path") },
		ordered: { inOrder: { by: byEq("workspace"), order: ["sort"] } },
	});
}
type LinkColumns = NonNullable<(typeof Links)["~columns"]>;

/** The cache, as the example reads it from outside the store (a store reads its own anywhere on its host). */
let cache: ReturnType<typeof cacheLinks> | undefined;

const plugin = defineFacet((h) => {
	h.serve(LinkStore, (_, self) => {
		const table = self.table(Links);
		const links = cacheLinks(self, table);
		cache = links;
		return {
			facts: { links },
			link: async (row, ctx) => {
				await self.tx(async (tx) => tx.put(table, row), ctx);
				return null;
			},
			// A bulk write: every path under `from` moves under `to`. The step selects its keys before it runs.
			move: async ({ from, to }, ctx) => {
				await self.tx(
					async (tx) =>
						tx.updateWhere(
							table,
							(l) => prefix(l.path, from),
							(l) => ({ path: replacePrefix(l.path, from, to) }),
						),
					ctx,
				);
				return null;
			},
		};
	});
	h.serve(Notebook, (_, self) => {
		const notes = self.table(Notes);
		const store = self.get(LinkStore, {});
		return {
			write: async ({ id, workspace }, ctx) => {
				try {
					await self.tx(async (tx) => {
						// Runs in the commit step, before the write, against the links as the commit finds them.
						tx.check((read) => {
							if (read(store.facts).links.index("here").get(workspace).size === 0) {
								throw new Error(`no links in ${workspace}`);
							}
						});
						tx.put(notes, { id, workspace });
					}, ctx);
					return "written";
				} catch (error) {
					return `refused: ${(error as Error).message}`;
				}
			},
		};
	});
});

const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
const host = createHost({ store, onError: console.error });
await host.load([{ name: "example", facet: plugin }], context);
const linkStore = await host.get(LinkStore, {}, context);
const notebook = await host.get(Notebook, {}, context);
const things = (rows: Iterable<{ readonly thing: string }>) => [...rows].map((row) => row.thing).join(", ");

// 5. Writes are just writes; after each commit the cache holds the rows the database stored.
await linkStore.link({ workspace: "family", thing: "groceries", path: "pi/family/", sort: 2 }, context);
await linkStore.link({ workspace: "family", thing: "recipes", path: "pi/family/kitchen/", sort: 1 }, context);
await linkStore.link({ workspace: "shop", thing: "groceries", path: "pi/shop/", sort: 1 }, context);
const links = cache!;
console.log(`5. in family: ${things(links.index("here").get("family").values())}`);
console.log(`   in order: ${things(links.ordered("inOrder").rows("family"))}`);
const linkedIn = [...links.index("byThing").get("groceries").values()].map((row) => row.workspace);
console.log(`   where groceries is linked: ${linkedIn.join(", ")}`);
console.log(`   under pi/family/: ${things(links.index("under").get("pi/family/").values())}`);

// 6. A bulk move: the rows it changed are refiled, and nobody listed them.
await linkStore.move({ from: "pi/family/", to: "pi/home/" }, context);
const moved = things(links.index("under").get("pi/home/").values());
console.log(`6. under pi/home/: ${moved}; under pi/family/: ${links.index("under").get("pi/family/").size}`);

// 7. Another plugin's write, checked against the store's facts in the commit step.
console.log(`7. ${await notebook.write({ id: "n1", workspace: "family" }, context)}`);
console.log(`   ${await notebook.write({ id: "n2", workspace: "garden" }, context)}`);

await host.close(context);
await store.close(context);
