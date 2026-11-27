// Counted work of one list per commit (decision "A list is its query's rows through one end", ERNDL-1177): query
// runs, probes (a window's keyed lookups count as probes) and rows read, through the write's context. A write costs
// what it wrote, never the list's length: no run, at most one keyed lookup and one row per written row.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { arr, bool, int, local, method, obj, queries, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet } from "../../src/host/index.ts";
import { eq } from "../../src/store/expression.ts";
import { query } from "../../src/store/query.ts";
import { defineTable } from "../../src/store/table.ts";
import { flushed, memoryStore, metered } from "../support.ts";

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
	members: { list: obj({ rows: arr(Item), moreAfter: bool() }), more: method() },
});

async function hosted(first: number, seed: number) {
	const store = await memoryStore();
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
	const screen = await host.get(Screen, { view: "v" }, context);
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
			for (let n = 1; n < 100; n++) others.push(await host.get(Screen, { view: `v${n}` }, context));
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
