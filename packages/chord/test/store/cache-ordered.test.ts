// Tests of a cached table's ordered indexes (ERNDL-1354, design §10 "Cached tables"): rows in the declared order then
// the key, one direction, text by code point as SQLite orders it; a row whose order is unchanged replaced in its slot,
// one moving within its entry shifting only the slots between, any other a splice out and in, counted (a row `where`
// leaves out none); an emptied entry released; entries built in bulk at activation; an entry fixed whole read by SQL.

import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { byEq, str } from "../../src/contracts/index.ts";
import { TableCache } from "../../src/store/cache.ts";
import { CommitFeed } from "../../src/store/cache-commit.ts";
import { OrderedIndex } from "../../src/store/cache-ordered.ts";
import { eq } from "../../src/store/expression.ts";
import { Interner } from "../../src/store/interner.ts";
import type { StagedWrite } from "../../src/store/step.ts";
import { defineTable } from "../../src/store/table.ts";
import { TableChanges } from "../../src/store/table-changes.ts";
import { memoryStore, metered, tableIn } from "../support.ts";
import { cacheWorld, commit, expectExact, type LinkRefs, link, unreported } from "./cache-world.ts";

const Items = defineTable("items", {
	version: 1,
	columns: { id: str(), group: str(), name: str() },
	key: ["id"],
	indexes: { by_name: ["group", "name"] },
});

describe("order", () => {
	it("text by code point, as SQLite's order: U+FFFF before a supplementary-plane character", async () => {
		const store = await memoryStore();
		const handle = await tableIn(store, Items);
		const staged: StagedWrite[] = [];
		const changes = new TableChanges(handle, staged);
		for (const [id, name] of [
			["1", "\u{1f600}"],
			["2", "\uffff"],
			["3", "a"],
		])
			changes.put({ id, group: "g", name });
		await store.commit(staged, { admit: () => true, adopt: () => {} }, context);
		const cache = new TableCache(
			Items,
			handle.sql.table,
			{ ordered: { byName: { by: byEq("group"), order: ["name"] } } },
			new Interner(),
			new CommitFeed(),
			"app.store",
		);
		await cache.load(store, unreported, context);
		const ordered = cache.ordered("byName");
		const { sql, params } = ordered.statement(["g"]);
		const stored = await store.read((executor) => executor.all<{ id: string }>(sql, ...params), context);
		expect(ordered.rows("g").map((row) => row.id)).toEqual(stored.map((row) => row.id));
		expect(ordered.rows("g").map((row) => row.id)).toEqual(["3", "2", "1"]);
	});

	it("ties broken by the key; descending reverses the whole order", async () => {
		const world = await cacheWorld([link("w", "b", "p/", 1), link("w", "a", "p/", 1), link("w", "c", "p/", 0)]);
		expect(
			world.cache
				.ordered("sorted")
				.rows("w")
				.map((row) => row.thing),
		).toEqual(["c", "a", "b"]);
		expect(
			world.cache
				.ordered("newest")
				.rows("w")
				.map((row) => row.thing),
		).toEqual(["b", "a", "c"]);
	});
});

describe("moves", () => {
	/** A world of `n` links in workspace `w`, `t0000` to `t(n-1)`, sorted by their number. */
	const wide = (n: number) =>
		cacheWorld(Array.from({ length: n }, (_, at) => link("w", `t${String(at).padStart(4, "0")}`, "p/", at)));

	it("a change of a column no index reads replaces the row in its slot: no splice, nothing moved", async () => {
		const { context: counting, counts } = await metered();
		const world = await wide(1000);
		await commit(world, { write: (tx) => tx.update({ workspace: "w", thing: "t0000" }, { note: "x" }) }, counting);
		expect(world.cache.ordered("sorted").rows("w")[0]).toMatchObject({ thing: "t0000", note: "x" });
		expect(world.cache.ordered("newest").rows("w").at(-1)).toMatchObject({ thing: "t0000", note: "x" });
		expect(counts()["chord.cache.splices"]).toBe(0);
		expect(counts()["chord.cache.bytes_moved"]).toBe(0);
		await expectExact(world);
	});

	it("a row moving within its entry shifts only the slots between its places", async () => {
		const { context: counting, counts } = await metered();
		const world = await wide(1000);
		// t0990 is at slot 9 of `newest` and slot 990 of `sorted`; bumped to the top of both orders.
		await commit(world, { write: (tx) => tx.update({ workspace: "w", thing: "t0990" }, { sort: 1005 }) }, counting);
		expect(world.cache.ordered("newest").rows("w")[0]?.thing).toBe("t0990");
		expect(world.cache.ordered("sorted").rows("w").at(-1)?.thing).toBe("t0990");
		expect(counts()["chord.cache.splices"]).toBe(2);
		expect(counts()["chord.cache.bytes_moved"]).toBe((9 + 9) * 8);
		await expectExact(world);
	});

	it("a change of no order column searches its entry once", async () => {
		const n = 1024;
		const world = await cacheWorld(
			Array.from({ length: n }, (_, at) => link("w", String(at), "p/", at)),
			{ ordered: { sorted: { by: byEq("workspace"), order: ["sort"] } } },
		);
		const compared = vi.spyOn(OrderedIndex.prototype, "compare");
		try {
			await commit(world, { write: (tx) => tx.update({ workspace: "w", thing: "521" }, { note: "renamed" }) });
			expect(world.cache.ordered("sorted").rows("w")[521]?.note).toBe("renamed");
			// One binary search for its slot, and the one comparison that finds its order unchanged.
			expect(compared.mock.calls.length).toBeLessThanOrEqual(Math.ceil(Math.log2(n + 1)) + 1);
		} finally {
			compared.mockRestore();
		}
	});

	it("a bump that leaves the row in its slot moves nothing and counts nothing", async () => {
		const { context: counting, counts } = await metered();
		const world = await cacheWorld([link("w", "a", "p/", 1), link("w", "b", "p/", 2)]);
		// b is the newest already: its order value changes, its place in both orders does not.
		await commit(world, { write: (tx) => tx.update({ workspace: "w", thing: "b" }, { sort: 3 }) }, counting);
		expect(
			world.cache
				.ordered("sorted")
				.rows("w")
				.map((row) => row.sort),
		).toEqual([1, 3]);
		expect(
			world.cache
				.ordered("newest")
				.rows("w")
				.map((row) => row.sort),
		).toEqual([3, 1]);
		expect(counts()["chord.cache.splices"]).toBe(0);
		expect(counts()["chord.cache.bytes_moved"]).toBe(0);
		await expectExact(world);
	});

	it("a row moving to another entry is a splice out and one in; an emptied entry goes", async () => {
		const { context: counting, counts } = await metered();
		const world = await cacheWorld([link("w", "a", "p/", 1), link("w", "b", "p/", 2), link("w", "c", "p/", 3)]);
		await commit(world, { write: (tx) => tx.deleteWhere((row: LinkRefs) => eq(row.thing, "a")) }, counting);
		// Out of slot 0 of `sorted` (two slots move) and slot 2 of `newest` (none).
		expect(counts()["chord.cache.splices"]).toBe(2);
		expect(counts()["chord.cache.bytes_moved"]).toBe(2 * 8);
		await commit(world, { write: (tx) => tx.deleteWhere((row: LinkRefs) => eq(row.workspace, "w")) });
		expect(world.cache.ordered("sorted").size).toBe(0);
		expect(world.cache.ordered("sorted").rows("w")).toEqual([]);
	});

	it("a row `where` leaves out is no splice", async () => {
		const { context: counting, counts } = await metered();
		const spec = { ordered: { shown: { by: byEq("workspace", { where: { shown: true } }), order: ["sort"] } } };
		const world = await cacheWorld([], spec);
		await commit(world, { write: (tx) => tx.put(link("w", "a", "p/", 1, false)) }, counting);
		await commit(world, { write: (tx) => tx.update({ workspace: "w", thing: "a" }, { note: "x" }) }, counting);
		expect(world.cache.ordered("shown").rows("w")).toEqual([]);
		expect(counts()["chord.cache.splices"] ?? 0).toBe(0);
	});
});

describe("activation", () => {
	it("builds each entry in bulk: one sort, no splice per loaded row", async () => {
		const n = 128;
		const filed = vi.spyOn(OrderedIndex.prototype, "file");
		try {
			// Key order is the reverse of the sort order: splicing each loaded row in would shift n(n-1)/2 slots.
			const rows = Array.from({ length: n }, (_, at) => link("w", String(at).padStart(4, "0"), "p/", n - at));
			const world = await cacheWorld(rows, { ordered: { sorted: { by: byEq("workspace"), order: ["sort"] } } });
			expect(
				world.cache
					.ordered("sorted")
					.rows("w")
					.map((row) => row.sort),
			).toEqual(Array.from({ length: n }, (_, at) => at + 1));
			expect(filed).not.toHaveBeenCalled();
		} finally {
			filed.mockRestore();
		}
	});

	it("an entry the `by` columns fix whole reads one row by an executable SQL read", async () => {
		const world = await cacheWorld([link("w", "a", "p/")], {
			ordered: { one: { by: byEq("workspace", "thing"), order: [] } },
		});
		const { sql, params } = world.cache.ordered("one").statement(["w", "a"]);
		expect(sql).not.toContain("ORDER BY");
		expect(await world.store.read((executor) => executor.all(sql, ...params), context)).toHaveLength(1);
	});
});
