// The list's layout (`list/layout.ts`): offsets from heights, the rows overlapping a band by binary search, a height
// changed in place moving only the offsets after it, the measured rows' total apart from the estimates, the measured
// height of the rows only removed.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Layout } from "../list/layout.ts";

/** No row measured. */
const NONE: ReadonlyMap<string, number> = new Map();

describe("the layout", () => {
	it("places rows by their heights and finds the rows in a band", () => {
		const layout = new Layout(["a", "b", "c", "d"], NONE, (index) => (index + 1) * 10);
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
		const layout = new Layout(["a", "b", "c"], new Map([["a", 10]]), () => 10);
		assert.equal(layout.setHeight(0, 25), true);
		assert.equal(layout.setHeight(0, 25), false);
		assert.deepEqual([layout.offset(1), layout.offset(2), layout.total], [25, 35, 45]);
		assert.deepEqual(new Layout([], NONE, () => 1).range(0, 100), [0, 0]);
	});

	it("sums the measured rows apart from the estimated ones, an estimate measured at its height counting too", () => {
		const layout = new Layout(["a", "b", "c"], new Map([["a", 30]]), () => 10);
		assert.deepEqual([layout.total, layout.measuredTotal], [50, 30]);
		assert.equal(layout.setHeight(1, 10), true, "an estimate measured at its height changes the layout");
		assert.equal(layout.setHeight(0, 20), true);
		assert.deepEqual([layout.total, layout.measuredTotal], [40, 30]);
	});

	it("measures the rows only removed, by key, estimates counting nothing; rows replaced by others are not removed", () => {
		const before = new Layout(
			["a", "q:1", "q:2", "working"],
			new Map([
				["q:1", 60],
				["q:2", 60],
			]),
			() => 10,
		);
		before.setHeight(3, 40);
		const after = new Layout(["a", "working"], NONE, () => 5);
		assert.equal(before.measuredRemoved(after), 120, "the queued rows' heights");
		assert.equal(after.measuredRemoved(new Layout(["working"], NONE, () => 5)), 0, "an estimated row");
		assert.equal(before.measuredRemoved(new Layout(["a", "q:2", "working", "b"], NONE, () => 5)), 0, "one replaced");
		assert.equal(before.measuredRemoved(before), 0);
	});
});
