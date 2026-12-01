// Tests of a cached table (ERNDL-1354, design §10 "Cached tables"): it loads every row in key order a page at a time
// in one turn of the commit queue; reads are synchronous and exact; row keys of several columns are short texts of
// interned numbers; an ended cache's reads throw; the change feed tells each adopted commit once, inside its
// publication, with its rows before and after; and distinct ids written and deleted leave no interned value, entry or
// heap behind.

import { describe, expect, expectTypeOf, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { str } from "../../src/contracts/index.ts";
import { ChordError } from "../../src/data/index.ts";
import { type CachedRowOf, TableCache } from "../../src/store/cache.ts";
import { CacheRefresh } from "../../src/store/cache-step.ts";
import { eq } from "../../src/store/expression.ts";
import { Interner } from "../../src/store/interner.ts";
import type { StagedWrite } from "../../src/store/step.ts";
import { defineTable } from "../../src/store/table.ts";
import { TableChanges } from "../../src/store/table-changes.ts";
import { holdNextCommit, metered, settledHeap, tableIn } from "../support.ts";
import { cacheWorld, commit, expectExact, type LinkRefs, Links, link, SPEC } from "./cache-world.ts";

describe("load", () => {
	it("reads every row in key order, a page of 1,000 at a time", async () => {
		const rows = Array.from({ length: 2500 }, (_, at) => link(`w${at % 7}`, `t${at}`, `pi/${at % 5}/`, at));
		const world = await cacheWorld(rows);
		const { context: counting, counts } = await metered();
		const again = new TableCache(Links, world.handle.sql.table, SPEC, new Interner(), "app.store");
		const statements = world.store.read.bind(world.store);
		let reads = 0;
		world.store.read = (read, ctx) => {
			reads++;
			return statements(read, ctx);
		};
		await again.load(world.store, counting);
		expect(reads).toBe(3);
		expect(again.size).toBe(2500);
		expect(counts()["chord.cache.loaded"]).toBe(2500);
		await expectExact({ ...world, cache: again });
	});

	it("loads in a turn of the commit queue: a commit queued before it is in it, none lands between", async () => {
		const world = await cacheWorld();
		const held = holdNextCommit(world.store);
		const queued = commit(world, { write: (tx) => tx.put(link("w", "a", "p/")) });
		await held.entered;
		const again = new TableCache(Links, world.handle.sql.table, SPEC, new Interner(), "app.store");
		const loading = again.load(world.store, context);
		held.release();
		await Promise.all([queued, loading]);
		expect(again.size).toBe(1);
		await commit(world, { write: (tx) => tx.put(link("w", "b", "p/")) });
		expect(again.size).toBe(2);
	});
});

describe("types", () => {
	it("a row holds the cached columns: by default every one but json(...) ones, typed as table reads type them", () => {
		type C = NonNullable<(typeof Links)["~columns"]>;
		expectTypeOf<CachedRowOf<C, Record<string, never>>>().toEqualTypeOf<{
			workspace: string;
			thing: string;
			path: string;
			sort: number;
			shown: boolean;
			note?: string;
		}>();
		expectTypeOf<CachedRowOf<C, { columns: readonly ["workspace", "thing", "meta"] }>>().toEqualTypeOf<{
			workspace: string;
			thing: string;
			meta?: { n: number };
		}>();
	});
});

describe("reads", () => {
	it("are synchronous and exact; a key of several columns is a short text of interned numbers", async () => {
		const world = await cacheWorld([link("w1", "a", "p/a/"), link("w2", "b", "p/b/")]);
		const row = world.cache.get({ workspace: "w2", thing: "b" })!;
		expect(row).toEqual({ workspace: "w2", thing: "b", path: "p/b/", sort: 0, shown: true });
		expect(world.cache.keyOfRow(row)).toMatch(/^[0-9a-z]+\.[0-9a-z]+$/);
		expect(world.cache.get({ workspace: "w9", thing: "b" })).toBeUndefined();
		expect(() => world.cache.index("nope")).toThrow('no index "nope"');
		expect(() => world.cache.ordered("nope")).toThrow('no ordered index "nope"');
	});

	it("an ended cache's reads throw its object's error and its store keeps it current no more", async () => {
		const world = await cacheWorld([link("w", "a", "p/")]);
		const ended = new ChordError({ code: "released", reason: "ended", message: "app.store ended" });
		const { cache, store, handle } = world;
		cache.end(store, ended);
		expect(() => cache.get({ workspace: "w", thing: "a" })).toThrow(ended);
		expect(() => cache.index("here").get("w")).toThrow(ended);
		expect(() => cache.ordered("sorted").rows("w")).toThrow(ended);
		expect(store.caches.get(handle.sql.table)).toBeUndefined();
	});
});

describe("the change feed", () => {
	it("tells each adopted commit once, inside its batch, with its rows before and after", async () => {
		const world = await cacheWorld([link("w", "a", "p/", 1)]);
		const inside: boolean[] = [];
		world.cache.subscribe(() => inside.push(world.batch.running));
		await commit(world, {
			write: (tx) => {
				tx.update({ workspace: "w", thing: "a" }, { sort: 2 });
				tx.put(link("w", "b", "p/b/"));
			},
		});
		await commit(world, { write: (tx) => tx.delete({ workspace: "w", thing: "a" }) });
		expect(inside).toEqual([true, true]);
		expect(
			world.feeds.map(({ changes }) => changes.map(({ before, after }) => [before?.sort, after?.thing])),
		).toEqual([
			[
				[1, "a"],
				[undefined, "b"],
			],
			[[2, undefined]],
		]);
		expect(world.feeds[0]!.table).toBe(world.handle.sql.table);
	});
});

describe("the change feed across caches", () => {
	it("tells a commit's changes once every cache of the commit adopted", async () => {
		const world = await cacheWorld();
		const Others = defineTable("others", { version: 1, columns: { id: str() }, key: ["id"] });
		const handle = await tableIn(world.store, Others);
		const others = new TableCache(Others, handle.sql.table, {}, new Interner(), "app.store");
		await others.load(world.store, context);
		const staged: StagedWrite[] = [];
		const links = new TableChanges(world.handle, staged);
		const rest = new TableChanges(handle, staged);
		links.put(link("w", "a", "p/"));
		rest.put({ id: "a" });
		const refresh = new CacheRefresh([links, rest], context);
		staged.push(refresh.write);
		const seen: number[][] = [];
		world.cache.subscribe(() => seen.push([world.cache.size, others.size]));
		others.subscribe(() => seen.push([world.cache.size, others.size]));
		const fence = { admit: () => true, adopt: () => world.batch.commit(() => refresh.adopt(), context) };
		await world.store.commit(staged, fence, context);
		expect(seen).toEqual([
			[1, 1],
			[1, 1],
		]);
	});
});

describe("memory", () => {
	it("distinct ids written and deleted return the interned values, entries and heap to their base", async () => {
		const world = await cacheWorld();
		const round = async (from: number) => {
			const ids = Array.from({ length: 2000 }, (_, at) => `${crypto.randomUUID()}-${from + at}`);
			await commit(world, {
				write: (tx) => {
					for (const id of ids) tx.put(link(id, crypto.randomUUID(), `pi/${id}/`));
				},
			});
			await commit(world, { write: (tx) => tx.deleteWhere((row: LinkRefs) => eq(row.shown, true)) });
		};
		await round(0);
		world.feeds.length = 0;
		const base = await settledHeap();
		for (let each = 1; each <= 5; each++) {
			await round(each * 2000);
			world.feeds.length = 0;
		}
		expect(world.cache.size).toBe(0);
		expect(world.cache.interned).toBe(0);
		for (const index of world.cache.filings) expect(index.size).toBe(0);
		// 10,000 links came and went; what stays is noise (well under a row's 300 bytes each).
		expect((await settledHeap()) - base).toBeLessThan(1_000_000);
	});
});
