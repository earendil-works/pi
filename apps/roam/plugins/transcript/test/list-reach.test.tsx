// Which of the list's groups have their rows (`list/reach.ts`), in a page laid out by hand: past the most rows the farthest
// let go of theirs at rest, a few at a time, each keeping its height, and get them back before the reader is there. Who
// scrolls, and when the list asks, is the list's (`transcript-view.test.ts`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { Reach } from "../list/reach.ts";

/** A scroller 100 px high over `count` groups of `rows` rows, each 50 px high, watched by `reach`. */
function laidOut(count: number, rows: number) {
	const scroller = document.body.appendChild(document.createElement("div"));
	scroller.style.cssText = "height: 100px; overflow-y: auto; overflow-anchor: none";
	const groups = Array.from({ length: count }, (_, id) => {
		const group = scroller.appendChild(document.createElement("div"));
		group.dataset.group = String(id);
		fill(group, rows);
		return group;
	});
	// What the list does when told: an emptied group without its rows at the height it keeps, each other with them.
	const reach = new Reach(() => {
		for (const group of groups) {
			const kept = reach.kept(Number(group.dataset.group));
			group.style.blockSize = kept === undefined ? "" : `${kept}px`;
			if (kept !== undefined) group.replaceChildren();
			else if (group.childElementCount === 0) fill(group, rows);
		}
	});
	reach.attach(scroller);
	for (const group of groups) reach.watch(group);
	const emptied = () =>
		groups.filter((group) => group.childElementCount === 0).map((group) => Number(group.dataset.group));
	return { scroller, groups, reach, emptied };
}

/** Draws `rows` rows in `group`. */
function fill(group: HTMLElement, rows: number): void {
	for (let at = 0; at < rows; at++) {
		const row = group.appendChild(document.createElement("p"));
		row.style.cssText = "height: 50px; margin: 0";
		row.textContent = `row ${at}`;
	}
}

/** Has `reach` tidy up until there is nothing left to do. */
function rest(reach: Reach): void {
	for (let frame = 0; frame < 1000 && reach.tidy(); frame++);
}

describe("the groups out of reach", () => {
	it("past the most rows let go of them, the farthest first and a few at a time, and keep their height", async () => {
		await componentPage({ builtIns: [], as: "owner" });
		const { scroller, reach, emptied } = laidOut(40, 10);
		await waitFor(() => assert.equal(reach.tidy(), true));
		assert.deepEqual(emptied(), [38, 39], "two at a time");
		rest(reach);
		// 400 rows down to 240.
		assert.deepEqual(
			emptied(),
			Array.from({ length: 16 }, (_, i) => 24 + i),
		);
		assert.equal(scroller.scrollHeight, 20_000);
		assert.equal(reach.emptiedWithin(), undefined, "none near");
	});

	it("get their rows back one at a time, the nearest first, before they are in view", async () => {
		await componentPage({ builtIns: [], as: "owner" });
		const { scroller, groups, reach, emptied } = laidOut(40, 10);
		await waitFor(() => {
			rest(reach);
			assert.equal(emptied().length, 16);
		});
		// The group at 12,000 px is within 24 viewports.
		scroller.scrollTop = 10_000;
		await waitFor(() => assert.equal(reach.emptiedWithin(), 1900));
		reach.fillNearest(15);
		assert.equal(groups[24]!.childElementCount, 10);
		assert.equal(groups[25]!.childElementCount, 0);
		assert.equal(scroller.scrollHeight, 20_000);
	});

	it("keep the rows a selection holds", async () => {
		await componentPage({ builtIns: [], as: "owner" });
		const { groups, reach, emptied } = laidOut(40, 10);
		const range = document.createRange();
		range.selectNodeContents(groups[35]!);
		range.setEnd(groups[39]!, 1);
		document.getSelection()!.removeAllRanges();
		document.getSelection()!.addRange(range);
		await waitFor(() => {
			rest(reach);
			assert.equal(emptied().length, 16);
		});
		// 400 rows down to 240 all the same: the farthest it doesn't hold.
		assert.deepEqual(
			emptied(),
			Array.from({ length: 16 }, (_, i) => 19 + i),
		);
	});
});
