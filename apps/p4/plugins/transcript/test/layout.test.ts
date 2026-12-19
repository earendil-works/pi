// The list's layout (`list/layout.ts`): offsets from heights, the rows overlapping a band by binary search, a height
// changed in place moving only the offsets after it, which rows are measured (the estimator learns from a row's first
// measurement only), a streaming row's height kept across its commit through an unambiguous alias.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Layout } from "../list/layout.ts";

/** No row measured. */
const NONE: ReadonlyMap<string, number> = new Map();

/** Rows measured `height` high, by key. */
const kept = (rows: readonly (readonly [string, number])[]) => new Map(rows);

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
		assert.equal(layout.setHeight(0, 25), true);
		assert.equal(layout.setHeight(0, 25), false);
		assert.deepEqual([layout.offset(1), layout.offset(2), layout.total], [25, 35, 45]);
		assert.deepEqual(new Layout([], NONE, () => 1).range(0, 100), [0, 0]);
	});

	it("tells measured rows from estimated ones, an estimate measured at its height changing the layout too", () => {
		const layout = new Layout(["a", "b", "c"], kept([["a", 30]]), () => 10);
		assert.deepEqual([layout.isMeasured(0), layout.isMeasured(1), layout.total], [true, false, 50]);
		assert.equal(layout.setHeight(1, 10), true, "an estimate measured at its height changes the layout");
		assert.equal(layout.isMeasured(1), true);
		assert.equal(layout.setHeight(1, 10), false, "measured again at its height: no change");
	});

	it("an orphan's anchor locates the loaded call without predicting its height", () => {
		const layout = new Layout(
			["run"],
			kept([["result", 200]]),
			() => 40,
			() => "working",
			() => "result",
		);
		assert.equal(layout.indexOf("result"), 0);
		assert.equal(layout.indexOf("working"), 0);
		assert.equal(layout.total, 40);
		assert.equal(layout.isMeasured(0), false);
	});

	it("keeps a streaming height measured across commit only through an unambiguous alias", () => {
		const measured = kept([["a:700", 200]]);
		const committed = new Layout(
			["entry:1"],
			measured,
			() => 10,
			() => "a:700",
		);
		assert.deepEqual([committed.total, committed.isMeasured(0)], [200, true]);

		measured.set("entry:1", 180);
		const canonical = new Layout(
			["entry:1"],
			measured,
			() => 10,
			() => "a:700",
		);
		assert.equal(canonical.total, 180);

		const ambiguous = new Layout(
			["entry:2", "entry:3"],
			measured,
			() => 10,
			() => "a:700",
		);
		assert.deepEqual([ambiguous.total, ambiguous.isMeasured(0)], [20, false]);
		const live = new Layout(
			["entry:2", "a:700"],
			measured,
			() => 10,
			(index) => (index === 0 ? "a:700" : undefined),
		);
		assert.equal(live.total, 210);
	});
});
