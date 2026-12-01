// Tests of a cached table's ordered indexes (ERNDL-1354, design §10 "Cached tables"): rows in the declared order then
// the key, one direction, text by code point as SQLite orders it; a splice per change, its moved slots counted as
// bytes; an emptied entry released.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { str } from "../../src/contracts/index.ts";
import { TableCache } from "../../src/store/cache.ts";
import { byEq } from "../../src/store/cache-index.ts";
import { eq } from "../../src/store/expression.ts";
import type { StagedWrite } from "../../src/store/step.ts";
import { defineTable } from "../../src/store/table.ts";
import { TableChanges } from "../../src/store/table-changes.ts";
import { memoryStore, metered, tableIn } from "../support.ts";
import { cacheWorld, commit, type LinkRefs, link } from "./cache-world.ts";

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
			"app.store",
		);
		await cache.load(store, context);
		const ordered = cache.orderedNamed("byName");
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

describe("splices", () => {
	it("counts the slots a commit's splices moved, as bytes, and releases an emptied entry", async () => {
		const { context: counting, counts } = await metered();
		const world = await cacheWorld([link("w", "a", "p/", 1), link("w", "b", "p/", 2), link("w", "c", "p/", 3)]);
		// "a" moves to the end: out of slot 0 (two slots move) and in at slot 2 (none), in each of the two indexes.
		await commit(world, { write: (tx) => tx.update({ workspace: "w", thing: "a" }, { sort: 9 }) }, counting);
		expect(counts()["chord.cache.splices"]).toBe(4);
		expect(counts()["chord.cache.bytes_moved"]).toBe((2 + 0 + 0 + 2) * 8);
		await commit(world, { write: (tx) => tx.deleteWhere((row: LinkRefs) => eq(row.workspace, "w")) });
		expect(world.cache.orderedNamed("sorted").size).toBe(0);
		expect(world.cache.ordered("sorted").rows("w")).toEqual([]);
	});
});
