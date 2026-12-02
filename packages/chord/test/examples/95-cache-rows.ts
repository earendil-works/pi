// Every row of a cached table (ERNDL-1395): `cache.rows()` iterates every row a cache holds, each once, in no stated
// order, with no index kept for it. Here an owner's directory lists every person and group a picker offers, and a step
// check reads every group through `read` to refuse a name that is taken, its group's earlier steps included.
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

/** A refusal of a group name that is taken. */
class NameTaken extends Error {}

const plugin = defineFacet((h) => {
	h.serve(Directory, (_, self) => {
		const [persons, groups] = [self.table(Persons), self.table(Groups)];
		// 2. No index: `rows()` reads every row as it is held.
		const cachedPersons = self.cache(persons, {});
		const cachedGroups = self.cache(groups, {});
		return {
			addPerson: async (person, ctx) => {
				await self.tx(async (tx) => tx.put(persons, person), ctx);
				return null;
			},
			// 3. In a step check, `read(cache).rows()` is every row as the commit finds it, earlier steps of its group
			// included: a name taken by a commit just before is seen.
			addGroup: async (group, ctx) => {
				await self.tx(async (tx) => {
					tx.check((read) => {
						for (const { name } of read(cachedGroups).rows()) {
							if (name === group.name) throw new NameTaken(`"${group.name}" is taken`);
						}
					});
					tx.put(groups, group);
				}, ctx);
				return null;
			},
			// 4. Everyone a picker offers: every person, then every group, sorted by name for the screen.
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

// 5. Two people and a group, then a second group asking for a taken name.
await directory.addPerson({ person: "p1", name: "Leo" }, context);
await directory.addPerson({ person: "p2", name: "Ann" }, context);
await directory.addGroup({ group: "g1", name: "Family" }, context);
const refused = await directory.addGroup({ group: "g2", name: "Family" }, context).catch((error: Error) => error);
console.log(`offers: ${(await directory.offers(context)).join(", ")}`);
console.log(`a second "Family": ${refused instanceof Error ? refused.message : "added"}`);

await host.close(context);
await store.close(context);
