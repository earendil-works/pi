// Tests of a commit group's overlay of a cache (ERNDL-1354): each row key's and entry's state after the group's steps,
// a later step's change replacing an earlier one's; and a view through it (rows by key, entries as `ReadonlyMap`s,
// ordered entries, size, every row by `rows()`: ERNDL-1395).

import { describe, expect, it } from "vitest";
import type { SqliteExecutor } from "../../src/sqlite/index.ts";
import type { CachedRow } from "../../src/store/cache-index.ts";
import { CacheView, Overlay } from "../../src/store/cache-overlay.ts";
import { cacheWorld, link } from "./cache-world.ts";

/** A backend transaction as an overlay knows it: its identity. */
const TRANSACTION = {} as SqliteExecutor;

describe("overlay", () => {
	it("keeps each key's state after the group's steps so far: a later step's change replaces an earlier one's", async () => {
		const world = await cacheWorld([link("w", "a", "p/", 1)]);
		const { cache } = world;
		const before = cache.get({ workspace: "w", thing: "a" })!;
		const key = cache.keyOfRow(before);
		const overlay = new Overlay(TRANSACTION);
		const moved: CachedRow = { ...before, sort: 5 };
		overlay.record({ key, before, after: moved }, cache.filings);
		expect(overlay.row(key)).toEqual({ row: moved });
		overlay.record({ key, before: moved, after: undefined }, cache.filings);
		expect(overlay.row(key)).toEqual({ row: undefined });
		expect(overlay.patches(cache.ordered("sorted"), "w")?.get(key)).toEqual({ row: undefined });
	});

	it("a view reads the adopted cache with the group's changes laid over it", async () => {
		const world = await cacheWorld([link("w", "a", "p/a/", 1), link("w", "b", "p/b/", 2)]);
		const { cache } = world;
		const a = cache.get({ workspace: "w", thing: "a" })!;
		const b = cache.get({ workspace: "w", thing: "b" })!;
		const overlay = new Overlay(TRANSACTION);
		overlay.record({ key: cache.keyOfRow(a), before: a, after: { ...a, sort: 3, path: "p/b/" } }, cache.filings);
		overlay.record({ key: cache.keyOfRow(b), before: b, after: undefined }, cache.filings);
		const view = new CacheView(cache, overlay, { open: true });
		expect(view.get({ workspace: "w", thing: "b" })).toBeUndefined();
		expect(view.size).toBe(1);
		expect([...view.index("under").get("p/b/").values()].map((row) => row.thing)).toEqual(["a"]);
		expect(view.index("under").get("p/a/").size).toBe(0);
		// A patched entry is a `ReadonlyMap`: its `forEach` calls back with `thisArg`.
		const told: unknown[] = [];
		const receiver = {};
		view
			.index("here")
			.get("w")
			.forEach(function (this: unknown, row) {
				told.push(this, row.thing);
			}, receiver);
		expect(told).toEqual([receiver, "a"]);
		expect(
			view
				.ordered("sorted")
				.rows("w")
				.map((row) => row.sort),
		).toEqual([3]);
		expect([...view.rows()]).toEqual([{ ...a, sort: 3, path: "p/b/" }]);
		// The adopted cache is untouched.
		expect(cache.size).toBe(2);
		expect([...cache.rows()]).toEqual([a, b]);
		expect(
			cache
				.ordered("sorted")
				.rows("w")
				.map((row) => row.thing),
		).toEqual(["a", "b"]);
	});

	it("a view's rows: the adopted ones the group did not change, then its present ones, each once", async () => {
		const world = await cacheWorld([link("w", "a", "p/a/", 1), link("w", "b", "p/b/", 2), link("w", "c", "p/c/", 3)]);
		const { cache } = world;
		const [a, b] = [cache.get({ workspace: "w", thing: "a" })!, cache.get({ workspace: "w", thing: "b" })!];
		// Without an overlay: the adopted rows themselves.
		const adopted = [...new CacheView(cache, undefined, { open: true }).rows()];
		expect(adopted).toEqual([...cache.rows()]);
		expect(adopted[0]).toBe(a);
		const overlay = new Overlay(TRANSACTION);
		const updated = { ...a, sort: 9 };
		overlay.record({ key: cache.keyOfRow(a), before: a, after: updated }, cache.filings);
		overlay.record({ key: cache.keyOfRow(b), before: b, after: undefined }, cache.filings);
		// A row put and then deleted by the group was never adopted: given nowhere.
		const added = link("w", "d", "p/d/", 4);
		cache.intern(added);
		overlay.record({ key: cache.keyOfRow(added), before: undefined, after: added }, cache.filings);
		const gone = link("w", "e", "p/e/", 5);
		cache.intern(gone);
		overlay.record({ key: cache.keyOfRow(gone), before: undefined, after: gone }, cache.filings);
		overlay.record({ key: cache.keyOfRow(gone), before: gone, after: undefined }, cache.filings);
		const view = new CacheView(cache, overlay, { open: true });
		const rows = [...view.rows()];
		expect(rows.map((row) => row.thing).sort()).toEqual(["a", "c", "d"]);
		expect(rows).toContain(updated);
		expect(rows).not.toContain(a);
		expect(rows.length).toBe(view.size);
	});

	it("a view's rows are refused once its check returned", async () => {
		const world = await cacheWorld([link("w", "a", "p/a/")]);
		const scope = { open: true };
		const view = new CacheView(world.cache, new Overlay(TRANSACTION), scope);
		scope.open = false;
		expect(() => view.rows()).toThrow(/after the check/);
	});
});
