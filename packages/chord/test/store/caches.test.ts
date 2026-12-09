// Tests of the store's caches (ERNDL-1354): a table's cache takes its place when it loads, a successor's replaces its
// predecessor's, and only the cache still in place leaves it.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { ChordError } from "../../src/data/index.ts";
import { TableCache } from "../../src/store/cache.ts";
import { CommitFeed } from "../../src/store/cache-commit.ts";
import { Interner } from "../../src/store/interner.ts";
import { cacheWorld, Links, SPEC, unreported } from "./cache-world.ts";

const ENDED = new ChordError({ code: "released", reason: "ended", message: "ended" });

describe("caches", () => {
	it("a successor's cache replaces its predecessor's; the predecessor's end leaves it in place", async () => {
		const { store, cache, handle } = await cacheWorld();
		expect(store.caches.get(handle.sql.table)).toBe(cache);
		const successor = new TableCache(Links, handle.sql.table, SPEC, new Interner(), new CommitFeed(), "app.store");
		await successor.load(store, unreported, context);
		expect(store.caches.get(handle.sql.table)).toBe(successor);
		cache.end(store, ENDED);
		expect(store.caches.get(handle.sql.table)).toBe(successor);
		successor.end(store, ENDED);
		expect(store.caches.get(handle.sql.table)).toBeUndefined();
	});
});
