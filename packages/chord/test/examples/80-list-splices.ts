// What a commit costs a long list (ERNDL-1177, D61, D70): a list of 5,000 loaded rows, watched, and writes beside it.
// A commit the list follows reads the rows it wrote by key, finds where they go by a binary search, and changes the
// list by splices: only the rows put in are decoded (the mapping runs once per changed row, never per loaded row), and
// the frame a watcher gets is the splices' ops, not a diff of 5,000 rows. A row edited where it stands is sent as the
// change of that row alone. The one walk left is a flat copy of the row array per commit, about 3 to 4.5 µs per 1,000
// rows (`benchmarks.md`, "Lists through one end").
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/80-list-splices.ts
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { arr, bool, int, local, method, obj, queries, str } from "../../src/contracts/index.ts";
import type { Op } from "../../src/delta/index.ts";
import { createHost, defineFacet } from "../../src/host/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { defineTable, eq, openStore, query, sqliteBackend } from "../../src/store/index.ts";

// A feed of posts, the newest first, and a screen's list of it.
const Post = obj({ id: int(), title: str(), at: int() });
const Feed = local("example.feed", {
	version: 1,
	params: {},
	members: {
		posts: queries(Post, { newest: obj({ feed: str() }) }),
		post: method(obj({ id: int(), title: str() })),
		retitle: method(obj({ id: int(), title: str() })),
		bump: method(int()),
	},
});
const PostRows = defineTable("example.post-rows", {
	version: 1,
	columns: { id: int(), feed: str(), title: str(), at: int() },
	key: ["id"],
	// The index the order runs on.
	indexes: { by_feed: ["feed", "at"] },
});

let clock = 0;
// How often the mapping ran: once per row a list decodes.
let decoded = 0;
const feedFacet = defineFacet((h) =>
	h.serve(Feed, (_, self) => {
		const rows = self.table(PostRows);
		return {
			posts: self.queries(
				rows,
				{
					map: ({ id, title, at }) => {
						decoded++;
						return { id, title, at };
					},
					reads: ["id", "title", "at"],
				},
				{
					newest: ({ feed }: { feed: string }) =>
						query(PostRows)
							.where((p) => eq(p.feed, feed))
							.orderBy((p) => p.at, "desc"),
				},
			),
			post: async ({ id, title }, ctx) => {
				await self.tx(async (tx) => tx.put(rows, { id, feed: "news", title, at: ++clock }), ctx);
				return null;
			},
			retitle: async ({ id, title }, ctx) => {
				await self.tx(async (tx) => tx.update(rows, { id }, { title }), ctx);
				return null;
			},
			bump: async (id, ctx) => {
				await self.tx(async (tx) => tx.update(rows, { id }, { at: ++clock }), ctx);
				return null;
			},
		};
	}),
);

// One list object per screen (`view`: the screen's own id). An object of empty params lives with the host from its
// start: its list would open on an empty feed and, showing everything, take every post that arrives.
const Screen = local("example.screen", {
	version: 1,
	params: { view: str() },
	members: { list: obj({ rows: arr(Post), moreAfter: bool() }), more: method() },
});
const screenFacet = defineFacet((h) =>
	h.serve(Screen, (_, self) => {
		const list = self.list("feed", [[self.get(Feed, {}).posts.newest, { feed: "news" }]], { first: 500 });
		return { list: list.value, more: (ctx) => list.more(ctx) };
	}),
);

const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
const host = createHost({ store, onError: (error) => console.error(error) });
await host.load(
	[
		{ name: "@example/feed", facet: feedFacet },
		{ name: "@example/screen", facet: screenFacet },
	],
	context,
);
const feed = await host.get(Feed, {}, context);
for (let id = 1; id <= 10_000; id++) await feed.post({ id, title: `post ${id}` }, context);

// 1. A screen loads 5,000 posts (a first page of 500 and nine more) and watches its list.
const screen = await host.get(Screen, { view: "tab-1" }, context);
while (screen.list.value.rows.length < 5_000) await screen.more(context);
const frames: (readonly Op[])[] = [];
const watch = await screen.list.watch(context);
// The value the watcher has: the one it acquired, then each frame's.
let seen = watch.value;
let arrived = () => {};
watch.start(async (call) => {
	if (call.kind !== "value") return;
	frames.push(call.ops);
	seen = call.value;
	arrived();
});
console.log("1. loaded:", screen.list.value.rows.length, "of 10,000 posts, more after:", screen.list.value.moreAfter);

/** An op as a line: a splice, or the path an op sets. */
const describe = (op: Op): string => {
	if (op[0] === "p") return `splice at ${op[2]}: -${op[3]} +${op[4].length}`;
	return op[0] === "r" ? "replace" : `${op[0]} ${op[1].join(".")}`;
};

/** Resolves once the watcher has the list's value: every frame of the writes made so far has arrived. */
const caughtUp = async () => {
	while (seen !== screen.list.value)
		await new Promise<void>((resolve) => {
			arrived = resolve;
		});
};

/** Runs `write` and prints what the list made of it: the frame's ops, and how many rows were decoded. */
const shown = async (what: string, write: () => Promise<unknown>) => {
	[frames.length, decoded] = [0, 0];
	await write();
	// The write's commit changed the list's value before it resolved; a write that changed nothing sends no frame.
	await caughtUp();
	const ops = frames.flat().map(describe);
	console.log(`${what}: ${decoded} ${decoded === 1 ? "row" : "rows"} decoded, frame [${ops.join(", ")}]`);
};

// 2. A new post: one splice at the top, the one new row decoded.
await shown("2. a new post   ", () => feed.post({ id: 10_001, title: "fresh" }, context));
// 3. A loaded post retitled where it stands: the change of that row alone (its title).
const middle = screen.list.value.rows[2_500]!.id;
await shown("3. a retitle    ", () => feed.retitle({ id: middle, title: "renamed" }, context));
// 4. A loaded post bumped to the top: two splices, out where it stood and in at the top.
await shown("4. a bump       ", () => feed.bump(middle, context));
// 5. A post behind the list's end changes: the list has nothing to show, so no frame and nothing decoded.
await shown("5. behind the end", () => feed.retitle({ id: 1, title: "old" }, context));

watch.stop();
screen.release();
feed.release();
await host.close(context);
await store.close(context);
