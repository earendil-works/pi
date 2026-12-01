// Tests of a commit group's overlay of a cache (ERNDL-1354): each row key's and entry's state after the group's steps,
// a later step's change replacing an earlier one's, a step's adoption clearing only what it set and no later step
// changed, the overlay empty once every step was adopted; and a view through it (rows, entries, ordered entries, size).

import { describe, expect, it } from "vitest";
import type { SqliteExecutor } from "../../src/sqlite/index.ts";
import type { CachedRow } from "../../src/store/cache-index.ts";
import { CacheView, Overlay, OverlayTag } from "../../src/store/cache-overlay.ts";
import { cacheWorld, link } from "./cache-world.ts";

/** A backend transaction as an overlay knows it: its identity. */
const TRANSACTION = {} as SqliteExecutor;

describe("overlay", () => {
	it("keeps each key's latest state; a step's adoption clears only what it set and no later step changed", async () => {
		const world = await cacheWorld([link("w", "a", "p/", 1)]);
		const { cache } = world;
		const before = cache.get({ workspace: "w", thing: "a" })!;
		const key = cache.keyOfRow(before);
		const overlay = new Overlay(TRANSACTION);
		const [first, second] = [new OverlayTag(), new OverlayTag()];
		const moved: CachedRow = { ...before, sort: 5 };
		overlay.record({ key, before, after: moved }, first, cache.filings);
		overlay.record({ key, before: moved, after: undefined }, second, cache.filings);
		expect(overlay.row(key)).toEqual({ row: undefined, tag: second });
		expect(overlay.adopted(first)).toBe(false);
		expect(overlay.row(key)?.tag).toBe(second);
		expect(overlay.adopted(second)).toBe(true);
		expect(overlay.row(key)).toBeUndefined();
	});

	it("a view reads the adopted cache with the group's changes laid over it", async () => {
		const world = await cacheWorld([link("w", "a", "p/a/", 1), link("w", "b", "p/b/", 2)]);
		const { cache } = world;
		const a = cache.get({ workspace: "w", thing: "a" })!;
		const b = cache.get({ workspace: "w", thing: "b" })!;
		const overlay = new Overlay(TRANSACTION);
		const tag = new OverlayTag();
		overlay.record({ key: cache.keyOfRow(a), before: a, after: { ...a, sort: 3, path: "p/b/" } }, tag, cache.filings);
		overlay.record({ key: cache.keyOfRow(b), before: b, after: undefined }, tag, cache.filings);
		const view = new CacheView(cache, overlay, { open: true });
		expect(view.get({ workspace: "w", thing: "b" })).toBeUndefined();
		expect(view.size).toBe(1);
		expect([...view.index("under").get("p/b/").values()].map((row) => row.thing)).toEqual(["a"]);
		expect(view.index("under").get("p/a/").size).toBe(0);
		expect(
			view
				.ordered("sorted")
				.rows("w")
				.map((row) => row.sort),
		).toEqual([3]);
		// The adopted cache is untouched.
		expect(cache.size).toBe(2);
		expect(
			cache
				.ordered("sorted")
				.rows("w")
				.map((row) => row.thing),
		).toEqual(["a", "b"]);
	});
});
