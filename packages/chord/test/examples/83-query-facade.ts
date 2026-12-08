// A facade over a store's named queries (decision "A facade re-exposes a reference's named queries", ERNDL-1290): the
// persons table belongs to a store (its writes run in the store's transactions), and a narrow object, `People`,
// offers others one of the store's queries as its own `queries` member, `persons: store.persons`. Its contract lists
// what it exposes (a subset, with the owner's schemas); readers hold only `People` and read the owner's query through
// it: its argument check, its rows, one shared read with the store's own readers. When the store restarts, `People`
// stays and its readers move to the successor's query.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/83-query-facade.ts
import { BACKGROUND_CONTEXT } from "../../src/context/index.ts";
import { arr, bool, local, method, obj, queries, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet } from "../../src/host/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { defineTable, inArray, openStore, query, sqliteBackend } from "../../src/store/index.ts";

const context = BACKGROUND_CONTEXT;

// 1. The store owns the table and offers two queries; `People` lists one of them, with the same schemas.
const Person = obj({ id: str(), name: str() });
const OfIds = obj({ ids: arr(str()) });
const Store = local("example.person-store", {
	version: 1,
	params: {},
	members: {
		persons: queries(Person, { ofIds: OfIds, all: obj({}) }),
		put: method(obj({ id: str(), name: str() })),
	},
});
const People = local("example.people", {
	version: 1,
	params: {},
	members: { persons: queries(Person, { ofIds: OfIds }) },
});
const Authors = local("example.authors", {
	version: 1,
	params: { ids: str() },
	members: { names: obj({ rows: arr(Person), more: bool() }) },
});
// A direct reader of the store, for comparison.
const Directly = local("example.directly", {
	version: 1,
	params: { ids: str() },
	members: { names: obj({ rows: arr(Person), more: bool() }) },
});

const Rows = defineTable("example.person-rows", { version: 1, columns: { id: str(), name: str() }, key: ["id"] });

/** The store's plugin; each call is new code, so a reload passing a new one restarts the store. */
const storePlugin = () => ({
	name: "@example/person-store",
	facet: defineFacet((host) => {
		host.serve(Store, (_, self) => {
			const table = self.table(Rows);
			return {
				persons: self.queries(
					table,
					{ map: (row) => ({ id: row.id, name: row.name }) },
					{
						// Runs on the key's index.
						ofIds: ({ ids }: { ids: string[] }) =>
							query(Rows)
								.where((r) => inArray(r.id, ids))
								.orderBy((r) => r.id),
						all: (_args: Record<string, never>) => query(Rows).orderBy((r) => r.id),
					},
				),
				put: async (row, ctx) => {
					await self.tx(async (tx) => tx.put(table, row), ctx);
					return null;
				},
			};
		});
	}),
});

// 2. The facade returns the store reference's `queries` member as its own; a reader reads it as any named query.
const peoplePlugin = {
	name: "@example/people",
	facet: defineFacet((host) => {
		host.serve(People, (_, self) => ({ persons: self.get(Store, {}).persons }));
		host.serve(Authors, ({ ids }, self) => ({
			names: self.liveQuery(self.get(People, {}).persons.ofIds, { ids: ids.split(",") }, { first: 10 }),
		}));
		host.serve(Directly, ({ ids }, self) => ({
			names: self.liveQuery(self.get(Store, {}).persons.ofIds, { ids: ids.split(",") }, { first: 10 }),
		}));
	}),
};

const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
const host = createHost({ store, onError: (error) => console.log("   report:", error.kind) });
await host.load([storePlugin(), peoplePlugin], context);
const persons = await host.get(Store, {}, context);
for (const [id, name] of [
	["anna", "Anna"],
	["ben", "Ben"],
	["kim", "Kim"],
]) {
	await persons.put({ id: id!, name: name! }, context);
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 10));

const authors = await host.get(Authors, { ids: "anna,kim" }, context);
const watch = await authors.names.watch(context);
watch.start(async (call) => {
	if (call.kind === "failed") console.log("   frame: failed,", (call.error as Error).message);
	else console.log("   frame:", JSON.stringify(call.ops));
});
console.log(
	"2. authors:",
	authors.names.value.rows.map((row) => row.name),
);
// The facade's reader and a direct reader of the same arguments share one read: the same value.
const directly = await host.get(Directly, { ids: "anna,kim" }, context);
console.log("   one read with a direct reader:", directly.names.value === authors.names.value);

// 3. The facade's reference has only what it lists; a page reads through it, checked by the owner's schema.
const people = await host.get(People, {}, context);
console.log("3. People's queries:", Object.keys(Object.getPrototypeOf(people.persons)));
console.log("   a page:", (await people.persons.ofIds.page({ ids: ["ben"] }, 5, context)).items);
await people.persons.ofIds
	.page({ ids: [1] } as never, 5, context)
	.catch((error: Error) => console.log("   refused:", error.message));

// 4. The store writes: the facade's reader gets the frame, as a direct reader would.
await persons.put({ id: "kim", name: "Kim L." }, context);
await settled();

// 5. The store restarts (a reload with new code): `People` stays, its reader reads the successor's query.
await host.reload([storePlugin(), peoplePlugin], context);
await settled();
await (await host.get(Store, {}, context)).put({ id: "anna", name: "Ada" }, context);
await settled();
console.log(
	"5. authors:",
	authors.names.value.rows.map((row) => row.name),
	"| state:",
	authors.state.value.kind,
);

await watch.stop();
await host.close(context);
await store.close(context);
