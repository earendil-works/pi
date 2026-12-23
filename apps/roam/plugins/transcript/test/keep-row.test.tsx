// The list's fallback where the browser has no scroll anchoring (`list/keep-row.ts`), on page stand-ins laid out by
// hand (jsdom has no layout): rows stacked at their heights, moved by the scroll position. The rule: the reader's first
// visible rows (never the top edge) are read at rest, and once rows above them came or changed, one scroll position
// puts the first of them still drawn back where it was.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { keptAt, placeAt, readPlace, visibleRows } from "../list/keep-row.ts";

/** A scroller of rows `heights` high (keys `edge`, then `r1`…), laid out one below the other, at scroll position 0. */
function laidOut(heights: readonly number[]) {
	const scroller = document.body.appendChild(document.createElement("div"));
	const rowsBox = scroller.appendChild(document.createElement("div"));
	Object.defineProperty(scroller, "scrollTop", { value: 0, writable: true });
	scroller.getBoundingClientRect = () => DOMRect.fromRect({ y: 0, height: 400 });
	const add = (key: string, height: number, before?: Element) => {
		const row = document.createElement("div");
		row.dataset.rowKey = key;
		row.dataset.scrollAnchor = key;
		row.getBoundingClientRect = () => {
			let y = 0;
			for (const each of rowsBox.children) {
				if (each === row) break;
				y += Number((each as HTMLElement).dataset.height);
			}
			return DOMRect.fromRect({ y: y - scroller.scrollTop, height });
		};
		row.dataset.height = String(height);
		rowsBox.insertBefore(row, before ?? null);
		return row;
	};
	for (const [at, height] of heights.entries()) {
		add(at === 0 ? "edge" : `r${at}`, height);
	}
	return { scroller, rowsBox, add };
}

describe("the fallback keeping the reader's row", () => {
	let page: PageStandIns | undefined;

	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	it("puts the reader's first visible row back where it was once rows came above it, the next where it left", async () => {
		page = await pageStandIns(
			{
				tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Root" },
				as: { person: ids.person("anna"), name: "Anna" },
			},
			context,
		);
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
		page = await pageStandIns(
			{
				tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Root" },
				as: { person: ids.person("anna"), name: "Anna" },
			},
			context,
		);
		const { scroller, rowsBox, add } = laidOut([40, 100, 100]);
		const kept = visibleRows(scroller, rowsBox);
		assert.equal(kept[0]?.element.dataset.rowKey, "r1");
		// A page arriving below the edge moves the reader's row, never the edge, down: the position follows it.
		add("p1", 200, rowsBox.children[1]);
		assert.equal(keptAt(scroller, kept), 200);
	});

	it("shows the same part of a message at another width, or the same distance to one that starts in view", async () => {
		page = await pageStandIns(
			{
				tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Root" },
				as: { person: ids.person("anna"), name: "Anna" },
			},
			context,
		);
		const { scroller, rowsBox } = laidOut([0, 200, 1_000, 200]);
		const halved = () => {
			for (const row of rowsBox.children) {
				const each = row as HTMLElement;
				each.dataset.height = String(Number(each.dataset.height) / 2);
				each.getBoundingClientRect = heightOf(each, each.getBoundingClientRect);
			}
		};
		// Six tenths into the long message, which is half as high at the new width.
		scroller.scrollTop = 800;
		const place = readPlace(scroller, rowsBox)!;
		assert.deepEqual([place.row.anchor, place.through], ["r2", 0.6]);
		assert.equal(placeAt(scroller, place), undefined, "nothing moved: no write");
		halved();
		assert.equal(placeAt(scroller, place), 400);
		place.row.element.dataset.scrollAnchor = "another";
		assert.equal(placeAt(scroller, place), undefined, "its row went: the browser's own keeping stands");
	});
});

/** `row`'s box at its place, as high as it is now. */
function heightOf(row: HTMLElement, box: () => DOMRect): () => DOMRect {
	return () => DOMRect.fromRect({ y: box().y, height: Number(row.dataset.height) });
}
