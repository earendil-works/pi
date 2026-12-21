// The rows' identity cache (`row-cache.ts`): the same inputs keep the row object, a changed input builds anew, a pass
// drops the keys it didn't ask for.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RowCache } from "../row-cache.ts";

describe("the row cache", () => {
	it("keeps a row while its inputs are the same objects, and only the rows a pass asked for", () => {
		const cache = new RowCache<{ n: number }>();
		const input = {};
		let built = 0;
		const build = () => ({ n: ++built });
		const first = cache.row("a", [input], build);
		cache.sweep();
		assert.equal(cache.row("a", [input], build), first);
		assert.notEqual(cache.row("b", [{}], build), first);
		cache.sweep();
		cache.sweep();
		assert.notEqual(cache.row("a", [input], build), first, "dropped by a pass that didn't ask for it");
		assert.equal(built, 3);
	});
});
