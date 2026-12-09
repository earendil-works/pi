// A commit's changes to all of an object's caches, in one call (ERNDL-1389): `self.subscribeCommit(listener)` in the
// factory calls `listener` once per commit that changed any of the object's caches, after every one of them adopted
// it, with each cache's changes (`commit.changes(cache)`). An owner whose memos read several tables updates them once
// per commit, never between one table's change and another's of the same commit: here who may do what, as Ann joins
// Family and Work and then leaves Family, which takes her Family ticks with her and keeps her Work one.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/93-commit-changes.ts
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { byEq, local, method, obj, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet } from "../../src/host/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { and, defineTable, eq, openStore, sqliteBackend } from "../../src/store/index.ts";

// 1. Two tables a rule reads together: who is a member of a workspace, and what each member may do there.
const Members = defineTable("members", {
	version: 1,
	columns: { workspace: str(), person: str() },
	key: ["workspace", "person"],
});
const Ticks = defineTable("ticks", {
	version: 1,
	columns: { workspace: str(), person: str(), tick: str() },
	key: ["workspace", "person", "tick"],
});

const People = local("example.people", {
	version: 1,
	params: {},
	members: {
		add: method(obj({ workspace: str(), person: str(), tick: str() })),
		remove: method(obj({ workspace: str(), person: str() })),
	},
});

/** What the store's memo held after each commit: who may do what, as one line. */
const memos: string[] = [];

const plugin = defineFacet((h) => {
	h.serve(People, (_, self) => {
		const [members, ticks] = [self.table(Members), self.table(Ticks)];
		// 2. Both tables cached; the ticks by workspace and person.
		const cachedMembers = self.cache(members, {});
		const cachedTicks = self.cache(ticks, { indexes: { of: byEq("workspace", "person") } });

		// 3. One call per commit, after both caches adopted it: the memo is rebuilt from a whole commit, never from the
		// members' change alone while the same commit's ticks are still to come.
		self.subscribeCommit((commit) => {
			const changed = commit.changes(cachedMembers).length + commit.changes(cachedTicks).length;
			const may = (workspace: string) =>
				[...cachedTicks.index("of").get(workspace, "ann").values()].map((row) => row.tick).join(", ") || "nothing";
			memos.push(`rows changed: ${changed}; ann may: ${may("family")} in family, ${may("work")} in work`);
		});

		return {
			add: async ({ workspace, person, tick }, ctx) => {
				await self.tx(async (tx) => {
					tx.put(members, { workspace, person });
					tx.put(ticks, { workspace, person, tick });
				}, ctx);
				return null;
			},
			// One commit that changes both tables: the member goes, and every tick of theirs in that workspace with them.
			remove: async ({ workspace, person }, ctx) => {
				await self.tx(async (tx) => {
					tx.delete(members, { workspace, person });
					tx.deleteWhere(ticks, (t) => and(eq(t.workspace, workspace), eq(t.person, person)));
				}, ctx);
				return null;
			},
		};
	});
});

const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
const host = createHost({ store, onError: console.error });
await host.load([{ name: "example", facet: plugin }], context);
const people = await host.get(People, {}, context);

// 4. Each commit: one call, with both tables' changes. Removing Ann from Family keeps what she may do in Work.
await people.add({ workspace: "family", person: "ann", tick: "edit" }, context);
await people.add({ workspace: "family", person: "ann", tick: "share" }, context);
await people.add({ workspace: "work", person: "ann", tick: "share" }, context);
await people.remove({ workspace: "family", person: "ann" }, context);
for (const [at, memo] of memos.entries()) console.log(`4.${at + 1} ${memo}`);

await host.close(context);
await store.close(context);
