// The list's layout (`list/layout.ts`): offsets from heights, the rows overlapping a band by binary search, a height
// changed in place moving only the offsets after it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Layout } from "../list/layout.ts";

describe("the layout", () => {
	it("places rows by their heights and finds the rows in a band", () => {
		const layout = new Layout(["a", "b", "c", "d"], (_key, index) => (index + 1) * 10);
		assert.equal(layout.total, 100);
		assert.deepEqual(
			[0, 1, 2, 3].map((i) => layout.offset(i)),
			[0, 10, 30, 60],
		);
		assert.deepEqual(layout.range(15, 35), [1, 3]);
		assert.deepEqual(layout.range(-50, 5), [0, 1]);
		assert.deepEqual(layout.range(95, 500), [3, 4]);
		assert.equal(layout.indexOf("c"), 2);
	});

	it("moves the offsets after a row whose height changed", () => {
		const layout = new Layout(["a", "b", "c"], () => 10);
		assert.equal(layout.setHeight(0, 25), true);
		assert.equal(layout.setHeight(0, 25), false);
		assert.deepEqual([layout.offset(1), layout.offset(2), layout.total], [25, 35, 45]);
		assert.deepEqual(new Layout([], () => 1).range(0, 100), [0, 0]);
	});
});
