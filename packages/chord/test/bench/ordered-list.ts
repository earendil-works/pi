// Benchmark of lists over an ordered source against lists over a named query (ERNDL-1317; x-lists' bench,
// /tmp/rework/lists-q1/report.md, as the baseline): `screens` lists of one source of `rows` rows by name, each a first
// page of 50 and two more pages (150 rows loaded), each watched by a listener that takes every frame. Mode `ordered`:
// the rows live in an in-memory index (`self.ordered`) that tells each change as one splice; mode `sql`: the same rows
// in a SQLite `:memory:` table read by a named query (`self.list` over it), each change a write. Modes `whole` and
// `whole-sql` (ERNDL-1411): the same sources, each screen's list read whole (`self.list(name, source)`, no options:
// every row, no `more`). Measured:
// - `first`: each screen's first value (from `host.get` to its watch's value);
// - `more`: each screen's two `more` calls (the call to its resolution; none in the whole modes);
// - `inside`: a row added in front of every window and taken out again (from the change to the last screen's frame),
//   per affected screen;
// - `outside`: a row added behind every window and taken out again (from the change until the host is idle again; in
//   the whole modes a row named after the last row, which joins every list: until the last screen's frame, in total);
// - the heap one more list object adds (over `screens - 5` after a warm-up of 5; six GCs 20 ms apart before a reading).
// Medians (min and max) of 200 rounds after 20 warm ones. Without telemetry. Run through heavy.sh bench, both modes in
// one run, alternating. Run by hand from packages/chord (not in CI):
//   node --conditions=source --experimental-strip-types --expose-gc test/bench/ordered-list.ts \
//     ordered|sql|whole|whole-sql [rows] [screens]
// The whole modes' case: `whole 10000 30` and `whole-sql 10000 30`.
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { listOf, local, method, obj, ordered, queries, str } from "../../src/contracts/index.ts";
import type { Op } from "../../src/delta/index.ts";
import { createHost, defineFacet, type FollowAttachment, type FollowObserver } from "../../src/host/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { defineTable, openStore, query, sqliteBackend } from "../../src/store/index.ts";

const mode = (["sql", "whole", "whole-sql"] as const).find((name) => name === process.argv[2]) ?? "ordered";
/** The rows live in the SQLite table (else in the in-memory index). */
const sql = mode === "sql" || mode === "whole-sql";
/** Each screen's list is read whole (else a first page of 50 and two more). */
const whole = mode === "whole" || mode === "whole-sql";
const rowCount = Number(process.argv[3] ?? 2000);
const screenCount = Number(process.argv[4] ?? 30);

const Thing = obj({ id: str(), name: str() });
type Thing = { id: string; name: string };
const Things = ordered(Thing, { key: ["id"], order: ["name"] });

const ThingRows = defineTable("bench.things", {
	version: 1,
	columns: { id: str(), name: str() },
	key: ["id"],
	indexes: { by_name: ["name"] },
});

/** The provider: an ordered member and a named query of the same rows, and the writes of the `sql` mode. */
const Source = local("bench.source", {
	version: 1,
	params: {},
	members: {
		rows: Things,
		named: queries(Thing, { all: obj({}) }),
		put: method(Thing),
		drop: method(str()),
	},
});
const Screen = local("bench.screen", {
	version: 1,
	params: { view: str() },
	members: { list: listOf(Thing), more: method() },
});

// The in-memory index of the `ordered` mode: every row by name; a change is one splice, told to its observers.
let index: Thing[] = [];
const observers = new Set<FollowObserver<unknown>>();
const attach = async (observer: FollowObserver<unknown>): Promise<FollowAttachment<Thing[]>> => {
	observers.add(observer);
	return { value: index, detach: () => void observers.delete(observer) };
};
/** The index with `ops` applied to it, made by `next`, told to the observers. */
const tell = (next: Thing[], ops: Op[]) => {
	index = next;
	for (const observer of observers) observer.advance({ kind: "value", value: index, ops, retired: false }, context);
};
/** Where `name` goes in the index (a binary search). */
const placeOf = (thing: Thing): number => {
	let [low, high] = [0, index.length];
	while (low < high) {
		const middle = (low + high) >>> 1;
		if (Things.compare(index[middle]!, thing) < 0) low = middle + 1;
		else high = middle;
	}
	return low;
};

const facet = defineFacet((h) => {
	h.serve(Source, (_params, self) => {
		const table = self.table(ThingRows);
		return {
			rows: self.ordered<Thing>(attach),
			named: self.queries(
				table,
				{ map: ({ id, name }) => ({ id, name }), reads: ["id", "name"] },
				{ all: (_args: Record<never, never>) => query(ThingRows).orderBy((t) => t.name) },
			),
			put: async (thing, ctx) => {
				await self.tx(async (tx) => tx.put(table, thing), ctx);
				return null;
			},
			drop: async (id, ctx) => {
				await self.tx(async (tx) => tx.delete(table, { id }), ctx);
				return null;
			},
		};
	});
	h.serve(Screen, (_params, self) => {
		const source = self.get(Source, {});
		if (whole) {
			const list = sql ? self.list("things", [[source.named.all, {}]]) : self.list("things", source.rows);
			return { list: list.value, more: async () => null };
		}
		const list = sql
			? self.list("things", [[source.named.all, {}]], { first: 50 })
			: self.list("things", source.rows, { first: 50 });
		return { list: list.value, more: (ctx) => list.more(ctx) };
	});
});

const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
const host = createHost({ store, onError: (error) => console.error(error) });
await host.load([{ name: "@bench/ordered", facet }], context);
const source = await host.get(Source, {}, context);
const names = Array.from({ length: rowCount }, (_, at) => ({ id: `t${at}`, name: `n${String(at).padStart(6, "0")}` }));
index = names;
if (sql) for (const thing of names) await source.put(thing, context);

const settle = () => new Promise((resolve) => setImmediate(resolve));
const heap = async () => {
	for (let round = 0; round < 6; round++) {
		await new Promise((resolve) => setTimeout(resolve, 20));
		globalThis.gc!();
	}
	return process.memoryUsage().heapUsed;
};

// The screens: each a first page and two more pages (or the whole list), watched; the frames counted.
let frames = 0;
let waiting: { count: number; done: () => void } | undefined;
const firsts: number[] = [];
const mores: number[] = [];
const kept: unknown[] = [];
const open = async (from: number, count: number) => {
	for (let at = from; at < from + count; at++) {
		const start = performance.now();
		const screen = await host.get(Screen, { view: `v${at}` }, context);
		(await screen.list.watch(context)).start(async () => {
			frames++;
			if (waiting !== undefined && --waiting.count === 0) waiting.done();
		});
		firsts.push(performance.now() - start);
		for (let page = 0; page < (whole ? 0 : 2); page++) {
			const start = performance.now();
			await screen.more(context);
			mores.push(performance.now() - start);
		}
		kept.push(screen);
	}
};
const warm = Math.min(5, screenCount - 1);
await open(0, warm);
const before = await heap();
await open(warm, screenCount - warm);
const perListKiB = ((await heap()) - before) / (screenCount - warm) / 1024;

/** Adds `thing` and takes it out again: the change's own way in each mode. */
const add = async (thing: Thing) => {
	if (sql) return source.put(thing, context);
	const at = placeOf(thing);
	tell([...index.slice(0, at), thing, ...index.slice(at)], [["p", [], at, 0, [thing]]]);
};
const drop = async (thing: Thing) => {
	if (sql) return source.drop(thing.id, context);
	const at = placeOf(thing);
	tell([...index.slice(0, at), ...index.slice(at + 1)], [["p", [], at, 1, []]]);
};

/** The time of `change` until every screen got its frame (`framed`) or the host is idle (`!framed`), in ms. */
const timed = async (change: () => Promise<unknown>, framed: boolean): Promise<number> => {
	const all = framed
		? new Promise<void>((resolve) => {
				waiting = { count: screenCount, done: resolve };
			})
		: undefined;
	const start = performance.now();
	await change();
	if (all !== undefined) await all;
	else await settle();
	waiting = undefined;
	return performance.now() - start;
};

const inside: number[] = [];
const outside: number[] = [];
const framesBefore = frames;
let outsideFrames = 0;
for (let round = -20; round < 200; round++) {
	// In front of every window: name between rows 20 and 21.
	const front = { id: `front${round}`, name: `n000020.${round}` };
	// Behind every window: near the back (paged), after the last row (whole: every list takes it).
	const back = { id: `back${round}`, name: `n${String(whole ? rowCount : rowCount - 10).padStart(6, "0")}.${round}` };
	const a = await timed(() => add(front), true);
	const b = await timed(() => drop(front), true);
	const counted = frames;
	const c = await timed(() => add(back), whole);
	const d = await timed(() => drop(back), whole);
	outsideFrames += frames - counted;
	if (round < 0) continue;
	inside.push(a / screenCount, b / screenCount);
	outside.push(c, d);
}

const stats = (times: number[]) => {
	const sorted = [...times].sort((x, y) => x - y);
	const us = (ms: number) => Math.round(ms * 10_000) / 10;
	return { median: us(sorted[sorted.length >> 1]!), min: us(sorted[0]!), max: us(sorted.at(-1)!) };
};
console.log(
	JSON.stringify({
		mode,
		rows: rowCount,
		screens: screenCount,
		firstUs: stats(firsts),
		moreUs: whole ? undefined : stats(mores),
		insidePerScreenUs: stats(inside),
		outsideUs: stats(outside),
		outsideFrames,
		frames: frames - framesBefore,
		perListKiB: +perListKiB.toFixed(1),
	}),
);
await host.close(context);
await store.close(context);
