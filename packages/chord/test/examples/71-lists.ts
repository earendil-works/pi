// Lists (slice 14 §4; decision "A list is its query's rows through one end"): `self.list(name, [[namedQuery, args]],
// { first })` is a named query a screen loads more of. A list is the query's rows from the start of its order through
// one end position (all of them while it has none), one read the store keeps current by the rows each commit wrote.
// So: loaded rows stay live; "load more" moves the end and sends only the new rows; a row that moves to the top (a
// list by last touch) moves in the same commit, with no gap and no duplicate, and the frame is that move: the splices
// of the rows the commit changed (D61), whatever the number of rows loaded; a list that shows everything takes every
// row that arrives; a reload of the list's plugin opens the list through the end it had.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/71-lists.ts
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { arr, bool, int, local, method, obj, queries, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet } from "../../src/host/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { defineTable, eq, openStore, query, sqliteBackend } from "../../src/store/index.ts";

// A store of a session's subagents, and the query a list reads: one session's, the newest touched first.
const Child = obj({ id: int(), name: str(), lastTouch: int() });
const Children = local("example.children", {
	version: 1,
	params: {},
	members: {
		children: queries(Child, { ofSession: obj({ session: str() }) }),
		spawn: method(obj({ session: str(), count: int() })),
		message: method(int()),
	},
});
const ChildRows = defineTable("example.child-rows", {
	version: 1,
	columns: { id: int(), session: str(), name: str(), lastTouch: int() },
	key: ["id"],
	// The index `ofSession` runs on: its condition's column, then its order.
	indexes: { of_session: ["session", "lastTouch"] },
});

let clock = 0;
let nextId = 0;
const storeFacet = defineFacet((h) =>
	h.serve(Children, (_, self) => {
		const rows = self.table(ChildRows);
		return {
			children: self.queries(
				rows,
				{ map: ({ id, name, lastTouch }) => ({ id, name, lastTouch }), reads: ["id", "name", "lastTouch"] },
				{
					ofSession: ({ session }: { session: string }) =>
						query(ChildRows)
							.where((c) => eq(c.session, session))
							.orderBy((c) => c.lastTouch, "desc"),
				},
			),
			spawn: async ({ session, count }, ctx) => {
				await self.tx(async (tx) => {
					for (let index = 0; index < count; index++) {
						tx.put(rows, { id: ++nextId, session, name: `agent ${nextId}`, lastTouch: ++clock });
					}
				}, ctx);
				return null;
			},
			// A message touches its child: an `update` of the column that changes.
			message: async (id, ctx) => {
				await self.tx(async (tx) => tx.update(rows, { id }, { lastTouch: ++clock }), ctx);
				return null;
			},
		};
	}),
);

// One list object per screen: `view` is the screen's own id (a fresh id is a fresh list). Its state member is
//    `{ rows, moreAfter }`, its method `more` loads the next page.
const Subagents = local("example.subagents", {
	version: 1,
	params: { session: str(), view: str() },
	members: { list: obj({ rows: arr(Child), moreAfter: bool() }), more: method() },
});
const listFacet = () =>
	defineFacet((h) =>
		h.serve(Subagents, ({ session }, self) => {
			const list = self.list("children", [[self.get(Children, {}).children.ofSession, { session }]], { first: 4 });
			return { list: list.value, more: (ctx) => list.more(ctx) };
		}),
	);

const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
const host = createHost({ store, onError: (error) => console.error(error) });
const storePlugin = { name: "@example/children", facet: storeFacet };
await host.load([storePlugin, { name: "@example/list", facet: listFacet() }], context);
const children = await host.get(Children, {}, context);
await children.spawn({ session: "s1", count: 10 }, context);

// 1. A screen holds its list: the first page, and whether rows may follow.
const screen = await host.get(Subagents, { session: "s1", view: "tab-1" }, context);
const shown = (): string => {
	const { rows, moreAfter } = screen.list.value;
	return `${rows.map((child) => child.id).join(" ")}${moreAfter ? " …" : ""}`;
};
console.log("1. the first page:", shown());

// 2. `more` adds one page. The rows already loaded are the same objects: a hold over a link gets only the new ones.
const loaded = screen.list.value.rows;
await screen.more(context);
console.log("2. after more:    ", shown(), "| loaded rows kept:", screen.list.value.rows[0] === loaded[0]);

// 3. A child in the second page gets a message and moves to the top, in one commit: one frame, the list never without
//    it and never with it twice. The frame is the change, not the list: a splice taking the child out where it stood
//    and one putting it in at the top (`["p", ["rows"], at, removed, rows]`); its other rows are not walked.
const watch = await screen.list.watch(context);
const spliceOf = (op: readonly unknown[]): string =>
	op[0] === "p"
		? `at ${op[2]}: -${op[3]} +[${(op[4] as { id: number }[]).map((child) => child.id)}]`
		: (op[0] as string);
// The value the watcher has: the one it acquired, then each frame's.
let seen = watch.value;
let arrived = () => {};
watch.start(async (call) => {
	if (call.kind !== "value") return;
	console.log("3. one frame:     ", shown(), "| its ops:", call.ops.map(spliceOf).join(", "));
	seen = call.value;
	arrived();
});
/** Resolves once the watcher has the list's value: the frames of the writes made so far have arrived. */
const caughtUp = async () => {
	while (seen !== screen.list.value)
		await new Promise<void>((resolve) => {
			arrived = resolve;
		});
};
await children.message(5, context);
await caughtUp();

//    A child nobody loaded yet gets a message: it enters the first page too. A new child appears at the top.
await children.message(1, context);
await children.spawn({ session: "s1", count: 1 }, context);
await caughtUp();
watch.stop();

// 4. A reload of the list's plugin: the successor opens the rows the list had (its end is the object's).
//    The reload resolves before the restarted screen is live again (its old attempt drains first): the screen's state,
//    watched from before the reload, says when its successor is live.
const state = await screen.state.watch(context);
const successor = new Promise<void>((resolve) =>
	state.start(async (call) => {
		if (call.kind === "value" && call.value.kind === "live") resolve();
	}),
);
await host.reload([storePlugin, { name: "@example/list", facet: listFacet() }], context);
await successor;
state.stop();
console.log("4. after a reload:", shown());

// 5. To the end: a list without an end shows everything, so a child spawned later appears by itself.
while (screen.list.value.moreAfter) await screen.more(context);
console.log("5. everything:    ", shown());

screen.release();
children.release();
await host.close(context);
await store.close(context);
