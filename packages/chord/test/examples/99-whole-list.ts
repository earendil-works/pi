// A list read whole (ERNDL-1411): `self.list(name, source)` without `{ first }` reads every row from its first value.
// It has no end, so `moreAfter` stays false and the handle has no `more`; otherwise it is a list as any: it backs a
// `listOf` member, runs only while something follows it, and sends each change as row diffs. A tree's level of
// workspaces comes from an ordered member a runtime keeps in memory; a notebook's notes come from a named query.
// It prints both lists after each step: their first values, a workspace made and one renamed, a note added and one
// edited, with the frames each change sent.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/99-whole-list.ts
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { int, listOf, local, method, obj, ordered, queries, type Static, str } from "../../src/contracts/index.ts";
import type { Op } from "../../src/delta/index.ts";
import { createHost, defineFacet, type FollowObserver, sortedSplices } from "../../src/host/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { defineTable, eq, openStore, query, sqliteBackend } from "../../src/store/index.ts";

// 1. Workspaces by name, kept in memory by a runtime (as the World keeps a level of its tree).
const Workspace = obj({ id: str(), name: str() });
type Workspace = Static<typeof Workspace>;
const Workspaces = ordered(Workspace, { key: ["id"], order: ["name"] });
const Level = local("example.level", { version: 1, params: {}, members: { rows: Workspaces } });

let level: Workspace[] = [
	{ id: "w1", name: "Design" },
	{ id: "w2", name: "Infra" },
	{ id: "w3", name: "Research" },
];
const observers = new Set<FollowObserver<unknown>>();
/** The level becomes `next`: its observers are told the ops `sortedSplices` gives. */
function setLevel(next: Workspace[]): void {
	const after = [...next].sort((a, b) => Workspaces.compare(a, b));
	const ops: Op[] = sortedSplices(level, after, Workspaces);
	level = after;
	for (const observer of observers) observer.advance({ kind: "value", value: level, ops, retired: false }, context);
}

// 2. Notes in a table, read by a named query: one notebook's, by position.
const Note = obj({ id: int(), text: str(), position: int() });
const NoteRows = defineTable("example.note-rows", {
	version: 1,
	columns: { id: int(), notebook: str(), text: str(), position: int() },
	key: ["id"],
	indexes: { of_notebook: ["notebook", "position"] },
});
const Notes = local("example.notes", {
	version: 1,
	params: {},
	members: {
		notes: queries(Note, { of: obj({ notebook: str() }) }),
		put: method(obj({ id: int(), notebook: str(), text: str(), position: int() })),
	},
});

// 3. A screen: both lists read whole. The handles are `{ value }`, no `more`.
const Screen = local("example.screen", {
	version: 1,
	params: { view: str() },
	members: { workspaces: listOf(Workspace), notes: listOf(Note) },
});

const plugin = defineFacet((h) => {
	h.serve(Level, (_params, self) => ({
		rows: self.ordered<Workspace>(async (observer) => {
			observers.add(observer);
			return { value: level, detach: () => void observers.delete(observer) };
		}),
	}));
	h.serve(Notes, (_params, self) => {
		const rows = self.table(NoteRows);
		return {
			notes: self.queries(
				rows,
				{ map: ({ id, text, position }) => ({ id, text, position }), reads: ["id", "text", "position"] },
				{
					of: ({ notebook }: { notebook: string }) =>
						query(NoteRows)
							.where((n) => eq(n.notebook, notebook))
							.orderBy((n) => n.position),
				},
			),
			put: async (note, ctx) => {
				await self.tx(async (tx) => tx.put(rows, note), ctx);
				return null;
			},
		};
	});
	h.serve(Screen, (_params, self) => {
		const workspaces = self.list("workspaces", self.get(Level, {}).rows);
		const notes = self.list("notes", [[self.get(Notes, {}).notes.of, { notebook: "ideas" }]]);
		return { workspaces: workspaces.value, notes: notes.value };
	});
});

const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
const host = createHost({ store, onError: console.error });
await host.load([{ name: "example", facet: plugin }], context);
const notes = await host.get(Notes, {}, context);
for (let id = 1; id <= 4; id++)
	await notes.put({ id, notebook: "ideas", text: `idea ${id}`, position: id * 10 }, context);

// 4. Watching the screen's members runs both lists; each frame is printed as its ops.
const screen = await host.get(Screen, { view: "v" }, context);
const frames: string[] = [];
for (const member of ["workspaces", "notes"] as const) {
	(await screen[member].watch(context)).start(async (call) => {
		if (call.kind === "value") frames.push(`${member}: ${JSON.stringify(call.ops)}`);
	});
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const shown = () => {
	const { rows: spaces, moreAfter } = screen.workspaces.value;
	const written = screen.notes.value.rows.map((note) => note.text).join(", ");
	return `workspaces ${spaces.map((each) => each.name).join(", ")} (moreAfter ${moreAfter}); notes ${written}`;
};
console.log(`1. first values: ${shown()}`);

// 5. A workspace made and another renamed: one splice in, one row's own diff.
setLevel([...level, { id: "w4", name: "Marketing" }]);
await settle();
setLevel(level.map((each) => (each.id === "w2" ? { ...each, name: "Infrastructure" } : each)));
await settle();
console.log(`2. made Marketing, renamed Infra: ${shown()}`);

// 6. A note put between two others, and one edited: followed by the rows each commit wrote, no run of the query.
await notes.put({ id: 5, notebook: "ideas", text: "idea 5", position: 15 }, context);
await notes.put({ id: 3, notebook: "ideas", text: "idea 3, edited", position: 30 }, context);
await settle();
console.log(`3. added idea 5, edited idea 3: ${shown()}`);
console.log(`frames:\n  ${frames.join("\n  ")}`);

await host.close(context);
await store.close(context);
