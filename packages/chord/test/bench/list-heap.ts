// Benchmark of what a list keeps and what a commit costs it (the hot-path pass, 2026-11-26; ERNDL-1177, D61, D70): a
// session's subagents by last touch (two columns read; `test/bench/slice-14.ts`'s list), `first` 50, each list loaded
// to `loaded` rows by `more` and watched by a listener that takes every frame. The heap one list object adds, measured
// over `lists - 5` lists after a warm-up of 5; then the time of a message that moves the middle loaded child to the
// top with all `lists` lists open (the write's own time: the store refreshes every list before the commit returns):
// median, min and max of 1,000 after 100 warm ones, and messages per second. Without telemetry (no recorder). On a
// SQLite `:memory:` store. A heap reading settles first: six GCs, 20 ms apart, so finalizers and pending callbacks run
// (a measurement method, not a wait for an event). Run A/B: copy this file into a worktree of the base and alternate.
// Run by hand from packages/chord (not in CI):
//   node --conditions=source --experimental-strip-types --expose-gc test/bench/list-heap.ts [loaded] [lists]
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { int, listOf, local, method, obj, queries, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet } from "../../src/host/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { defineTable, eq, openStore, query, sqliteBackend } from "../../src/store/index.ts";

const ChildRows = defineTable("children", {
	version: 1,
	columns: { id: int(), session: str(), lastTouch: int() },
	key: ["id"],
	indexes: { by_session: ["session", "lastTouch"] },
});
const Child = obj({ id: int(), lastTouch: int() });
const Children = local("bench.children", {
	version: 1,
	params: {},
	members: {
		children: queries(Child, { ofSession: obj({ session: str() }) }),
		spawn: method(int()),
		message: method(obj({ id: int(), at: int() })),
	},
});
const Subagents = local("bench.subagents", {
	version: 1,
	params: { view: str() },
	members: { list: listOf(Child), more: method() },
});
const facet = defineFacet((h) => {
	h.serve(Children, (_, self) => {
		const rows = self.table(ChildRows);
		return {
			children: self.queries(
				rows,
				{ map: ({ id, lastTouch }) => ({ id, lastTouch }), reads: ["id", "lastTouch"] },
				{
					ofSession: ({ session }: { session: string }) =>
						query(ChildRows)
							.where((c) => eq(c.session, session))
							.orderBy((c) => c.lastTouch, "desc"),
				},
			),
			message: async ({ id, at }, ctx) => {
				await self.tx(async (tx) => tx.update(rows, { id }, { lastTouch: at }), ctx);
				return null;
			},
			spawn: async (count, ctx) => {
				await self.tx(async (tx) => {
					for (let id = 1; id <= count; id++) tx.put(rows, { id, session: "s", lastTouch: id });
				}, ctx);
				return null;
			},
		};
	});
	h.serve(Subagents, (_, self) => {
		const list = self.list("children", [[self.get(Children, {}).children.ofSession, { session: "s" }]], {
			first: 50,
		});
		return { list: list.value, more: (ctx) => list.more(ctx) as never };
	});
});
const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
const host = createHost({ store, onError: (e) => console.error(e) });
await host.load([{ name: "@bench/lists", facet }], context);
const children = await host.get(Children, {}, context);
const loaded = Number(process.argv[2] ?? 1000);
const lists = Number(process.argv[3] ?? 35);
await children.spawn(loaded + 1000, context);
const heap = async () => {
	for (let r = 0; r < 6; r++) {
		await new Promise((resolve) => setTimeout(resolve, 20));
		globalThis.gc!();
	}
	return process.memoryUsage().heapUsed;
};
const kept: { list: { value: { rows: { id: number }[] } } }[] = [];
let frames = 0;
const open = async (from: number, count: number) => {
	for (let i = from; i < from + count; i++) {
		const screen = await host.get(Subagents, { view: `v${i}` }, context);
		// Watched first: a list nobody follows has no value (ERNDL-1242), and reads only while followed.
		(await screen.list.watch(context)).start(async () => {
			frames++;
		});
		while (screen.list.value.rows.length < loaded) await screen.more(context);
		kept.push(screen);
	}
};
const warm = Math.min(5, lists - 1);
await open(0, warm);
const before = await heap();
await open(warm, lists - warm);
const perList = ((await heap()) - before) / (lists - warm) / 1024;
const [screen] = kept;
let at = 10_000_000;
const times: number[] = [];
const started = performance.now();
for (let message = -100; message < 1_000; message++) {
	const id = screen!.list.value.rows[loaded >> 1]!.id;
	const start = performance.now();
	await children.message({ id, at: ++at }, context);
	if (message >= 0) times.push(performance.now() - start);
}
const perSecond = Math.round(1_100 / ((performance.now() - started) / 1000));
times.sort((a, b) => a - b);
const us = (ms: number) => Math.round(ms * 1000);
console.log(
	JSON.stringify({
		loaded,
		lists,
		perListKiB: +perList.toFixed(1),
		messageUs: { median: us(times[times.length >> 1]!), min: us(times[0]!), max: us(times.at(-1)!) },
		perSecond,
		frames,
	}),
);
await host.close(context);
