// The list's layout (`list/layout.ts`): offsets from heights, the rows overlapping a band by binary search, a height
// changed in place moving only the offsets after it, the measured rows' total apart from the estimates, the measured
// height of the rows only removed, the width each height was measured at.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Measured } from "../list/heights.ts";
import { Layout } from "../list/layout.ts";

/** The rows' width the cases measure at. */
const W = 600;

/** No row measured. */
const NONE: ReadonlyMap<string, Measured> = new Map();

/** Rows measured `height` high at `width` (`W` unless given), by key. */
const kept = (rows: readonly (readonly [string, number, number?])[]) =>
	new Map(rows.map(([key, height, width = W]): [string, Measured] => [key, { height, width }]));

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
		const layout = new Layout(["a", "b", "c"], kept([["a", 10]]), () => 10);
		assert.equal(layout.setHeight(0, 25, W), true);
		assert.equal(layout.setHeight(0, 25, W), false);
		assert.deepEqual([layout.offset(1), layout.offset(2), layout.total], [25, 35, 45]);
		assert.deepEqual(new Layout([], NONE, () => 1).range(0, 100), [0, 0]);
	});

	it("sums the measured rows apart from the estimated ones, an estimate measured at its height counting too", () => {
		const layout = new Layout(["a", "b", "c"], kept([["a", 30]]), () => 10);
		assert.deepEqual([layout.total, layout.measuredTotal], [50, 30]);
		assert.equal(layout.setHeight(1, 10, W), true, "an estimate measured at its height changes the layout");
		assert.equal(layout.setHeight(0, 20, W), true);
		assert.deepEqual([layout.total, layout.measuredTotal], [40, 30]);
	});

	it("keeps a streaming height measured across commit only through an unambiguous alias", () => {
		const measured = kept([["a:700", 200]]);
		const before = new Layout(["a:700"], measured, () => 10);
		const committed = new Layout(
			["entry:1"],
			measured,
			() => 10,
			() => "a:700",
		);
		assert.equal(before.measuredRemoved(committed), 0);
		assert.deepEqual([committed.total, committed.measuredTotal], [200, 200]);

		measured.set("entry:1", { height: 180, width: W });
		const canonical = new Layout(
			["entry:1"],
			measured,
			() => 10,
			() => "a:700",
		);
		assert.deepEqual([canonical.total, canonical.measuredTotal], [180, 180]);

		const ambiguous = new Layout(
			["entry:2", "entry:3"],
			measured,
			() => 10,
			() => "a:700",
		);
		assert.deepEqual([ambiguous.total, ambiguous.measuredTotal], [20, 0]);
		const live = new Layout(
			["entry:2", "a:700"],
			measured,
			() => 10,
			(index) => (index === 0 ? "a:700" : undefined),
		);
		assert.deepEqual([live.total, live.measuredTotal], [210, 200]);
	});

	it("measures the rows only removed, by key, estimates counting nothing; rows replaced by others are not removed", () => {
		const before = new Layout(
			["a", "q:1", "q:2", "working"],
			kept([
				["q:1", 60],
				["q:2", 60],
			]),
			() => 10,
		);
		before.setHeight(3, 40, W);
		const after = new Layout(["a", "working"], NONE, () => 5);
		assert.equal(before.measuredRemoved(after), 120, "the queued rows' heights");
		assert.equal(after.measuredRemoved(new Layout(["working"], NONE, () => 5)), 0, "an estimated row");
		assert.equal(before.measuredRemoved(new Layout(["a", "q:2", "working", "b"], NONE, () => 5)), 0, "one replaced");
		assert.equal(before.measuredRemoved(before), 0);
	});

	it("keeps the width each height was measured at: a kept one's, then the latest measurement's; none for an estimate", () => {
		const layout = new Layout(["a", "b"], kept([["a", 30, 300]]), () => 10);
		assert.deepEqual([layout.widthAt(0), layout.widthAt(1)], [300, undefined]);
		assert.deepEqual([layout.total, layout.measuredTotal], [40, 30], "a kept at another width still counts");
		assert.equal(layout.setHeight(0, 30, W), false, "the same height at another width moves nothing");
		assert.equal(layout.setHeight(1, 20, W), true);
		assert.deepEqual([layout.widthAt(0), layout.widthAt(1)], [W, W]);
		assert.deepEqual([layout.total, layout.measuredTotal], [50, 50]);
	});
});
