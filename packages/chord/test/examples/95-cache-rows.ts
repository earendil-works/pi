// Every row of a cached table (ERNDL-1395): `cache.rows()` iterates every row a cache holds, each once, in no stated
// order, with no index kept for it. Here an owner's directory lists every person and group a picker offers; after a
// commit, the next call finds the new row.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/95-cache-rows.ts
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { arr, local, method, obj, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet } from "../../src/host/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { defineTable, openStore, sqliteBackend } from "../../src/store/index.ts";

// 1. People and groups: small tables an owner keeps whole in memory.
const Persons = defineTable("persons", { version: 1, columns: { person: str(), name: str() }, key: ["person"] });
const Groups = defineTable("groups", { version: 1, columns: { group: str(), name: str() }, key: ["group"] });

const Directory = local("example.directory", {
	version: 1,
	params: {},
	members: {
		addPerson: method(obj({ person: str(), name: str() })),
		addGroup: method(obj({ group: str(), name: str() })),
		offers: method(undefined, arr(str())),
	},
});

const plugin = defineFacet((h) => {
	h.serve(Directory, (_, self) => {
		const [persons, groups] = [self.table(Persons), self.table(Groups)];
		// 2. No index: `rows()` reads every row as it is held, so nothing is kept only to walk the table.
		const cachedPersons = self.cache(persons, {});
		const cachedGroups = self.cache(groups, {});
		return {
			addPerson: async (person, ctx) => {
				await self.tx(async (tx) => tx.put(persons, person), ctx);
				return null;
			},
			addGroup: async (group, ctx) => {
				await self.tx(async (tx) => tx.put(groups, group), ctx);
				return null;
			},
			// 3. Everyone a picker offers: every person, then every group, sorted by name for the screen. The walk is
			// synchronous and read now: a later call walks the rows as later commits left them.
			offers: async () => {
				const names = (rows: Iterable<{ readonly name: string }>) => [...rows].map(({ name }) => name).sort();
				return [...names(cachedPersons.rows()), ...names(cachedGroups.rows())];
			},
		};
	});
});

const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
const host = createHost({ store, onError: console.error });
await host.load([{ name: "example", facet: plugin }], context);
const directory = await host.get(Directory, {}, context);

// 4. Two people and a group, then one more person.
await directory.addPerson({ person: "p1", name: "Leo" }, context);
await directory.addPerson({ person: "p2", name: "Ann" }, context);
await directory.addGroup({ group: "g1", name: "Family" }, context);
console.log(`offers: ${(await directory.offers(context)).join(", ")}`);
await directory.addPerson({ person: "p3", name: "Mia" }, context);
console.log(`after Mia joined: ${(await directory.offers(context)).join(", ")}`);

await host.close(context);
await store.close(context);
