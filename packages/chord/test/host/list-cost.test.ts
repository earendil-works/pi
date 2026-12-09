// Counted work of one list per commit (decision "A list is its query's rows through one end", ERNDL-1177): query
// runs, probes (a window's keyed lookups count as probes) and rows read, through the write's context. A write costs
// what it wrote, never the list's length: no run, at most one keyed lookup and one row per written row. And what the
// list makes of it (D61): only the rows it changed are decoded, and its frame is their splices, not a diff.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { arr, int, listOf, local, method, obj, queries, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet } from "../../src/host/index.ts";
import { DecodedRows } from "../../src/store/decoded-rows.ts";
import { eq } from "../../src/store/expression.ts";
import { query } from "../../src/store/query.ts";
import type { ChordStore } from "../../src/store/store.ts";
import { defineTable } from "../../src/store/table.ts";
import { COUNTS_COMPILES } from "../sqlite/helpers.ts";
import { compileCountingStore, flushed, following, framesOf, memoryStore, metered } from "../support.ts";

const Rows = defineTable("rows", {
	version: 1,
	columns: { id: int(), group: str(), touched: int(), title: str({ default: "" }) },
	key: ["id"],
	indexes: { by_group: ["group", "touched"] },
});
const Item = obj({ id: int(), touched: int(), title: str() });
const Store = local("app.rows", {
	version: 1,
	params: {},
	members: {
		rows: queries(Item, { ofGroup: obj({ group: str() }) }),
		put: method(arr(obj({ id: int(), group: str(), touched: int() }))),
		touch: method(obj({ id: int(), at: int() })),
		rename: method(obj({ id: int(), title: str() })),
		drop: method(int()),
	},
});
const Screen = local("app.screen", {
	version: 1,
	params: { view: str() },
	members: { list: listOf(Item), more: method() },
});

async function hosted(first: number, seed: number, on?: ChordStore) {
	const store = on ?? (await memoryStore());
	const host = createHost({ store, onError: () => {} });
	const facet = defineFacet((h) => {
		h.serve(Store, (_, self) => {
			const table = self.table(Rows);
			return {
				rows: self.queries(
					table,
					{
						map: (row) => ({ id: row.id, touched: row.touched, title: row.title }),
						reads: ["id", "touched", "title"],
					},
					{
						ofGroup: ({ group }: { group: string }) =>
							query(Rows)
								.where((r) => eq(r.group, group))
								.orderBy((r) => r.touched, "desc"),
					},
				),
				put: async (rows, ctx) => {
					await self.tx(async (tx) => {
						for (const row of rows) tx.put(table, row);
					}, ctx);
					return null;
				},
				touch: async ({ id, at }, ctx) => {
					await self.tx(async (tx) => tx.update(table, { id }, { touched: at }), ctx);
					return null;
				},
				rename: async ({ id, title }, ctx) => {
					await self.tx(async (tx) => tx.update(table, { id }, { title }), ctx);
					return null;
				},
				drop: async (id, ctx) => {
					await self.tx(async (tx) => tx.delete(table, { id }), ctx);
					return null;
				},
			};
		});
		h.serve(Screen, (_params, self) => {
			const list = self.list("rows", [[self.get(Store, {}).rows.ofGroup, { group: "a" }]], { first });
			return { list: list.value, more: (ctx) => list.more(ctx) };
		});
	});
	await host.load([{ name: "@test/cost", facet }], context);
	const rows = await host.get(Store, {}, context);
	await rows.put(
		Array.from({ length: seed }, (_, n) => ({ id: n + 1, group: "a", touched: n + 1 })),
		context,
	);
	await rows.put([{ id: 1_000_000, group: "b", touched: 5 }], context);
	const screen = await following(await host.get(Screen, { view: "v" }, context), "list");
	return { store, host, rows, screen };
}

describe("counted work per commit", () => {
	for (const [name, first, seed, mores] of [
		["notes: 51 rows, first 50", 50, 51, 0],
		["a long list: 1,000 of 1,200 rows loaded, first 50", 50, 1200, 19],
		["a checklist: 500 rows, first 1000", 1000, 500, 0],
	] as const) {
		it(name, async () => {
			const { store, host, rows, screen } = await hosted(first, seed);
			for (let n = 0; n < mores; n++) await screen.more(context);
			const loaded = screen.list.value.rows.length;
			const reads = store.reads.on("app.rows:rows")?.size;
			let clock = 1_000_000;
			let next = 2_000_000;
			const middle = () => screen.list.value.rows[loaded >> 1]!.id;
			// Each write with the most keyed lookups and rows it may cost.
			const writes: [string, number, (ctx: typeof context) => Promise<unknown>][] = [
				["a row added in front", 1, (ctx) => rows.put([{ id: ++next, group: "a", touched: ++clock }], ctx)],
				["a loaded row touched to the top", 1, (ctx) => rows.touch({ id: middle(), at: ++clock }, ctx)],
				["a loaded row renamed", 1, (ctx) => rows.rename({ id: middle(), title: `t${++clock}` }, ctx)],
				["a loaded row deleted", 0, (ctx) => rows.drop(middle(), ctx)],
				["a row behind the list added", 1, (ctx) => rows.put([{ id: ++next, group: "a", touched: -clock }], ctx)],
				["a row of another list added", 0, (ctx) => rows.put([{ id: ++next, group: "b", touched: ++clock }], ctx)],
				[
					"5 rows added in front, one transaction",
					5,
					(ctx) =>
						rows.put(
							[1, 2, 3, 4, 5].map(() => ({ id: ++next, group: "a", touched: ++clock })),
							ctx,
						),
				],
			];
			// Past eight written rows a window of fewer than 72 rows runs (as many rows as it has); a longer one asks on.
			if (loaded >= 72) {
				writes.push([
					"9 rows added in front, one transaction",
					9,
					(ctx) =>
						rows.put(
							[1, 2, 3, 4, 5, 6, 7, 8, 9].map(() => ({ id: ++next, group: "a", touched: ++clock })),
							ctx,
						),
				]);
			}
			const lines: string[] = [];
			for (const [what, most, write] of writes) {
				await write(context);
				await flushed();
				const meter = await metered();
				await write(meter.context);
				await flushed();
				const counts = meter.counts();
				const [runs, probes, read] = [
					counts["chord.query.runs"] ?? 0,
					counts["chord.query.probes"] ?? 0,
					counts["chord.query.rows"] ?? 0,
				];
				expect([what, runs, probes <= most, read <= most]).toEqual([what, 0, true, true]);
				lines.push(
					`  ${what}: ${counts["chord.query.runs"] ?? 0} runs, ${counts["chord.query.probes"] ?? 0} probes, ${counts["chord.query.rows"] ?? 0} rows read`,
				);
			}
			console.log(
				`${name} (${loaded} loaded, ${reads} registered reads, ${screen.list.value.rows.length} at the end)\n${lines.join("\n")}`,
			);
			await host.close(context);
			await store.close(context);
		});
	}

	// RESULTS-delivery.md's loads, in-process: N objects each with its own list, one write, the write's own time (the
	// refresh runs every read before the commit returns).
	for (const [name, first, seed] of [
		["notes, 100 lists: a row added in front", 50, 51],
		["checklist, 100 lists: a loaded row renamed", 1000, 500],
	] as const) {
		it(name, async () => {
			const { store, host, rows, screen } = await hosted(first, seed);
			const others = [];
			for (let n = 1; n < 100; n++)
				others.push(await following(await host.get(Screen, { view: `v${n}` }, context), "list"));
			let clock = 1_000_000;
			let next = 2_000_000;
			const write = (ctx: typeof context) =>
				first === 50
					? rows.put([{ id: ++next, group: "a", touched: ++clock }], ctx)
					: rows.rename({ id: screen.list.value.rows[250]!.id, title: `t${++clock}` }, ctx);
			for (let n = 0; n < 10; n++) await write(context);
			const meter = await metered();
			await write(meter.context);
			const counts = meter.counts();
			const times: number[] = [];
			for (let n = 0; n < 40; n++) {
				const start = performance.now();
				await write(context);
				times.push(performance.now() - start);
			}
			times.sort((a, b) => a - b);
			console.log(
				`${name}: ${times[times.length >> 1]!.toFixed(2)} ms median (${times[0]!.toFixed(2)} min); ${counts["chord.query.runs"] ?? 0} runs, ${counts["chord.query.probes"] ?? 0} probes, ${counts["chord.query.rows"] ?? 0} rows read; ${others.length + 1} lists`,
			);
			await host.close(context);
			await store.close(context);
		});
	}
});

describe("statements compiled per run (D83)", () => {
	// A bound `LIMIT ?` made SQLite compile a window's statement at every run and load: its first page, a `more`'s
	// rows behind the end, a run through the end.
	it.skipIf(!COUNTS_COMPILES)(
		"a window's runs and loads compile nothing once their statements are prepared, whatever their limits (skipped where node:sqlite has no setAuthorizer)",
		async () => {
			const counting = await compileCountingStore();
			const { store, host, rows, screen } = await hosted(3, 20, counting.store);
			let clock = 1_000;
			let next = 2_000;
			// Past eight written rows a window of fewer than 72 rows runs through its end.
			const many = () =>
				rows.put(
					Array.from({ length: 9 }, () => ({ id: ++next, group: "a", touched: ++clock })),
					context,
				);
			await screen.more(context);
			await many();
			await rows.touch({ id: screen.list.value.rows[1]!.id, at: ++clock }, context);
			const before = counting.compiles();
			// Two `more`s share one load of six rows; another screen's first page; a run through the end; a touch.
			await Promise.all([screen.more(context), screen.more(context)]);
			const other = await following(await host.get(Screen, { view: "w" }, context), "list");
			await many();
			await rows.touch({ id: screen.list.value.rows[1]!.id, at: ++clock }, context);
			// Rows that arrive in front are taken: 3 + 3 loaded, 9 arrived, 6 loaded, 9 arrived; the other screen 3 + 9.
			expect([screen.list.value.rows.length, other.list.value.rows.length, counting.compiles() - before]).toEqual([
				30, 12, 0,
			]);
			await host.close(context);
			await store.close(context);
		},
	);
});

describe("the frame of a followed commit", () => {
	// D61: each commit decoded every loaded row again and diffed the whole value (1,000 rows per frame).
	it("decodes only the rows it put in and sends their splices, at 1,000 loaded rows", async () => {
		const { store, host, rows, screen } = await hosted(50, 1200);
		for (let n = 0; n < 19; n++) await screen.more(context);
		const frames = framesOf(await screen.list.watch(context));
		await flushed();
		const [whole, spliced] = [DecodedRows.prototype.decode, DecodedRows.prototype.spliced];
		const calls = { whole: 0, spliced: 0 };
		DecodedRows.prototype.decode = function (this: DecodedRows, ...args) {
			calls.whole++;
			return whole.apply(this, args);
		};
		DecodedRows.prototype.spliced = function (this: DecodedRows, ...args) {
			calls.spliced++;
			return spliced.apply(this, args);
		};
		try {
			const at = (n: number) => screen.list.value.rows[n]!;
			const writes: [string, () => Promise<unknown>, (row: { id: number }) => unknown][] = [
				[
					"added in front",
					() => rows.put([{ id: 5000, group: "a", touched: 5000 }], context),
					() => [["p", ["rows"], 0, 0, [{ id: 5000, touched: 5000, title: "" }]]],
				],
				[
					"renamed where it stands",
					() => rows.rename({ id: at(500).id, title: "new" }, context),
					() => [["a", ["rows", 500, "title"], "new"]],
				],
				[
					"touched to the top",
					() => rows.touch({ id: at(500).id, at: 6000 }, context),
					(row) => [
						["p", ["rows"], 0, 0, [{ ...row, touched: 6000 }]],
						["p", ["rows"], 501, 1, []],
					],
				],
				["deleted", () => rows.drop(at(500).id, context), () => [["p", ["rows"], 500, 1, []]]],
			];
			for (const [what, write, expected] of writes) {
				const row = at(500);
				frames.length = 0;
				[calls.whole, calls.spliced] = [0, 0];
				await write();
				await flushed();
				expect([what, frames.map(([, ops]) => ops), calls]).toEqual([
					what,
					[expected(row)],
					{ whole: 0, spliced: 1 },
				]);
			}
		} finally {
			[DecodedRows.prototype.decode, DecodedRows.prototype.spliced] = [whole, spliced];
		}
		await host.close(context);
		await store.close(context);
	});
});
