// A cache of the owner's records (ERNDL-1380): `self.cache(table, { columns, map, intern, indexes })` keeps a compact
// record per row instead of the table row: `map` picks what the owner reads and converts it (milliseconds to seconds,
// a JSON value to the one number the owner needs), `intern` shares the strings small enums repeat. A record keeps the
// key, every field an index reads and every `intern` column under the column's name with the row's value (Chord checks
// each record): the indexes mirror table indexes, so they file what SQL finds. Reads, indexes and the change feed are
// typed by `map`'s result.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/91-cache-records.ts
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { byEq, byPrefix, int, local, method, obj, opt, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet, type StoreSelf } from "../../src/host/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { defineTable, json, openStore, sqliteBackend, type Table } from "../../src/store/index.ts";

// 1. Sessions in a tree: a long path each, a kind and a state repeated by thousands of rows, a timestamp in
// milliseconds and a summary as JSON. Each index the cache declares mirrors a table index.
const Sessions = defineTable("sessions", {
	version: 1,
	columns: {
		id: str(),
		parent: str(),
		pathText: str(),
		kind: str(),
		attention: str(),
		title: str(),
		touchedAt: int(),
		summary: json(obj({ turns: int(), answeredAt: opt(int()) }), { version: 1 }),
	},
	key: ["id"],
	indexes: { by_parent: ["parent"], by_path: ["kind", "pathText"] },
});

const SessionStore = local("example.sessions", {
	version: 1,
	params: {},
	members: { touch: method(obj({ id: str(), title: str(), attention: str(), turns: int() })) },
});

// 2. The cache: the columns read back, the record of each row (what a sidebar reads, nothing else), the enums
// interned, the indexes over the record's fields.
function cacheSessions(self: StoreSelf, table: Table<SessionColumns, readonly ["id"]>) {
	return self.cache(table, {
		columns: ["id", "parent", "pathText", "kind", "attention", "touchedAt", "summary"],
		map: (row) => ({
			id: row.id,
			parent: row.parent,
			pathText: row.pathText,
			kind: row.kind,
			attention: row.attention,
			touched: Math.floor(row.touchedAt / 1000), // seconds: a small integer, no heap number
			turns: row.summary.turns, // the one field of the summary the sidebar shows
		}),
		intern: ["kind", "attention"],
		indexes: { children: byEq("parent"), underOf: byPrefix("pathText", { eq: ["kind"] }) },
	});
}
type SessionColumns = NonNullable<(typeof Sessions)["~columns"]>;

/** The cache, as the example reads it from outside the store (a store reads its own anywhere on its host). */
let cache: ReturnType<typeof cacheSessions> | undefined;

const plugin = defineFacet((h) => {
	h.serve(SessionStore, (_, self) => {
		const sessions = self.table(Sessions);
		const records = cacheSessions(self, sessions);
		cache = records;
		// 3. The feed tells the records a commit changed, before and after.
		records.subscribe((changes) => {
			for (const { before, after } of changes) {
				console.log(`   feed: ${after?.id}: ${before?.attention ?? "(new)"} -> ${after?.attention}`);
			}
		});
		return {
			touch: async ({ id, title, attention, turns }, ctx) => {
				const row = { id, parent: "team", pathText: `pi/team/${id}`, kind: "session", attention, title };
				const touchedAt = 1_764_600_000_000 + turns * 1000;
				await self.tx(async (tx) => tx.put(sessions, { ...row, touchedAt, summary: { turns } }), ctx);
				return null;
			},
		};
	});
});

const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
const host = createHost({ store, onError: console.error });
await host.load([{ name: "example", facet: plugin }], context);
const sessionStore = await host.get(SessionStore, {}, context);

// 4. Writes are just writes; the cache holds each session's record.
console.log("4. two sessions in pi/team/:");
await sessionStore.touch({ id: "s1", title: "Fix the build", attention: "working", turns: 3 }, context);
await sessionStore.touch({ id: "s2", title: "Plan the week", attention: "none", turns: 1 }, context);
const records = cache!;
console.log(`   s1: ${JSON.stringify(records.get({ id: "s1" }))}`);
const under = [...records.index("underOf").get("pi/team/", "session").values()].map((record) => record.id);
console.log(`   children of team: ${records.index("children").get("team").size}; sessions under pi/team/: ${under}`);

// 5. A change the record shows is told; one it leaves equal (the title is not in it) is read back and not told.
console.log("5. s1 needs you, then only its title changes:");
await sessionStore.touch({ id: "s1", title: "Fix the build", attention: "needs-you", turns: 3 }, context);
await sessionStore.touch({ id: "s1", title: "Fix the CI build", attention: "needs-you", turns: 3 }, context);
console.log(`   s1 is still: ${records.get({ id: "s1" })?.attention}`);

await host.close(context);
await store.close(context);
