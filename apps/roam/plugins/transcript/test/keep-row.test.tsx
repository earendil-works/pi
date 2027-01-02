// The list's fallback where the browser has no scroll anchoring (`list/keep-row.ts`), in a page laid out by
// hand, so that each height is the case's: rows stacked at their heights, moved by the scroll position. The rule: the reader's first
// visible rows (never the top edge) are read at rest, and once rows above them came or changed, one scroll position
// puts the first of them still drawn back where it was.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { grownBelow, keptAt, visibleRows } from "../list/keep-row.ts";

/** A scroller of rows `heights` high (keys `edge`, then `r1`…), laid out one below the other, at scroll position 0. */
function laidOut(heights: readonly number[]) {
	const scroller = document.body.appendChild(document.createElement("div"));
	// The browser's own anchoring off: the fallback is for browsers without it.
	scroller.style.cssText =
		"position: fixed; inset: 0 auto auto 0; width: 300px; height: 400px; overflow-y: auto; overflow-anchor: none";
	const rowsBox = scroller.appendChild(document.createElement("div"));
	// Room below, so that every position the cases ask for can be scrolled to.
	scroller.appendChild(document.createElement("div")).style.height = "1000px";
	const add = (key: string, height: number, before?: Element) => {
		const row = document.createElement("div");
		row.dataset.rowKey = key;
		row.dataset.scrollAnchor = key;
		row.style.height = `${height}px`;
		rowsBox.insertBefore(row, before ?? null);
		return row;
	};
	for (const [at, height] of heights.entries()) {
		add(at === 0 ? "edge" : `r${at}`, height);
	}
	return { scroller, rowsBox, add };
}

describe("the fallback keeping the reader's row", () => {
	let _page: ComponentPage | undefined;

	it("puts the reader's first visible row back where it was once rows came above it, the next where it left", async () => {
		_page = await componentPage({ builtIns: [], as: "owner" });
		const { scroller, rowsBox, add } = laidOut([40, 100, 100, 100, 100]);
		scroller.scrollTop = 150;
		const kept = visibleRows(scroller, rowsBox);
		assert.deepEqual(
			kept.map((row) => [row.element.dataset.rowKey, row.top]),
			[
				["r2", -10],
				["r3", 90],
				["r4", 190],
			],
			"the first visible rows and their tops",
		);
		assert.equal(keptAt(scroller, kept), undefined, "nothing moved: no write");
		// A page of 300 px arrives below the edge: the reader's row goes down by it, the position follows.
		add("p1", 300, rowsBox.children[1]);
		assert.equal(keptAt(scroller, kept), 450);
		// The reader's row's element holds another row now (a run's row keyed after the row before it): the next one is
		// put back.
		kept[0]!.element.dataset.scrollAnchor = "r0";
		assert.equal(keptAt(scroller, kept), 450);
		// The next one left (a gap filled, 100 px less above the one after it): the one after it.
		kept[1]!.element.remove();
		assert.equal(keptAt(scroller, kept), 350);
	});

	it("never keeps the top edge: at the top the first row below it is the reader's", async () => {
		_page = await componentPage({ builtIns: [], as: "owner" });
		const { scroller, rowsBox, add } = laidOut([40, 100, 100]);
		const kept = visibleRows(scroller, rowsBox);
		assert.equal(kept[0]?.element.dataset.rowKey, "r1");
		// A page arriving below the edge moves the reader's row, never the edge, down: the position follows it.
		add("p1", 200, rowsBox.children[1]);
		assert.equal(keptAt(scroller, kept), 200);
	});

	// A plugin draws the transcript scaled: what is read from the screen is scaled, a margin isn't.
	it("counts what came below in the layout's pixels, also where the list is drawn scaled", async () => {
		_page = await componentPage({ builtIns: [], as: "owner" });
		const { scroller, rowsBox, add } = laidOut([40, 100, 100, 100, 100]);
		scroller.scrollTop = 150;
		for (const scale of ["1", "0.5", "1.25"]) {
			scroller.style.transform = `scale(${scale})`;
			const kept = visibleRows(scroller, rowsBox);
			const row = add(`below ${scale}`, 400);
			assert.ok(Math.abs(grownBelow(scroller, rowsBox, kept) - 400) < 1, `an answer of 400 px at scale ${scale}`);
			row.remove();
			assert.equal(grownBelow(scroller, rowsBox, kept), 0, "gone again");
			scroller.style.height = "300px";
			assert.ok(Math.abs(grownBelow(scroller, rowsBox, kept) - 100) < 1, "a viewport 100 px lower counts too");
			scroller.style.height = "400px";
		}
	});

	it("reads nothing while the list is scaled to nothing, and counts what came meanwhile once it shows", async () => {
		_page = await componentPage({ builtIns: [], as: "owner" });
		const { scroller, rowsBox, add } = laidOut([40, 100, 100, 100, 100]);
		scroller.scrollTop = 150;
		const kept = visibleRows(scroller, rowsBox);
		scroller.style.transform = "scale(0)";
		add("below", 400);
		assert.equal(grownBelow(scroller, rowsBox, kept), 0);
		scroller.style.transform = "";
		assert.equal(grownBelow(scroller, rowsBox, kept), 400);
	});
});
