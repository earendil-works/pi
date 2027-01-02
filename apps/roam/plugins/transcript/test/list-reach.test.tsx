// What of the list's groups costs anything (`list/reach.ts`), in a page laid out by hand: a group out of reach is skipped at
// rest at the height it had, comes back before it is in view, and past the most rows the farthest let go of theirs and get
// them back. Who scrolls, and when the list asks, is the list's (`transcript-view.test.ts`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { Reach } from "../list/reach.ts";

/** A scroller 100 px high over `count` groups of `rows` rows, each 50 px high, watched by `reach`. */
function laidOut(count: number, rows: number) {
	const style = document.head.appendChild(document.createElement("style"));
	style.textContent = `[data-group] { contain-intrinsic-block-size: auto 0px; } [data-far] { content-visibility: auto; }
		[data-emptied] { content-visibility: hidden; }`;
	const scroller = document.body.appendChild(document.createElement("div"));
	scroller.style.cssText = "height: 100px; overflow-y: auto; overflow-anchor: none";
	const groups = Array.from({ length: count }, (_, id) => {
		const group = scroller.appendChild(document.createElement("div"));
		group.dataset.group = String(id);
		fill(group, rows);
		return group;
	});
	let drawn = 0;
	// What the list does when told: an emptied group without its rows, each other with them.
	const reach = new Reach(() => {
		drawn += 1;
		for (const group of groups) {
			const draws = reach.draws(Number(group.dataset.group));
			group.toggleAttribute("data-emptied", !draws);
			if (!draws) group.replaceChildren();
			else if (group.childElementCount === 0) fill(group, rows);
		}
		reach.drawn();
	});
	reach.attach(scroller);
	for (const group of groups) reach.watch(group);
	const ids = (mark: string) =>
		groups.filter((group) => group.hasAttribute(mark)).map((group) => Number(group.dataset.group));
	return {
		scroller,
		groups,
		reach,
		far: () => ids("data-far"),
		emptied: () => ids("data-emptied"),
		drawn: () => drawn,
	};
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
	it("are skipped at rest at the height they had, and come back before they are in view", async () => {
		await componentPage({ builtIns: [], as: "owner" });
		const { scroller, reach, far } = laidOut(50, 2);
		// 38 viewports are laid out: the groups past 3,900 px are far.
		await waitFor(() => {
			rest(reach);
			assert.deepEqual(far(), [40, 41, 42, 43, 44, 45, 46, 47, 48, 49]);
		});
		assert.equal(scroller.scrollHeight, 5000, "each at the height it had");
		scroller.scrollTop = 4100;
		await waitFor(() => assert.deepEqual(far(), []));
		await waitFor(() => {
			rest(reach);
			assert.deepEqual(far(), [0, 1]);
		});
		assert.equal(scroller.scrollHeight, 5000);
	});

	it("under a flick wait to be skipped until many were left behind", async () => {
		await componentPage({ builtIns: [], as: "owner" });
		const { reach, far } = laidOut(72, 2);
		await waitFor(() => assert.equal(reach.skipMost(), true));
		assert.equal(far().length, 2, "two at a time");
		while (reach.skipMost());
		assert.equal(far().length, 12, "of 32 out of reach the last 20 wait");
	});

	it("past the most rows let go of them, the farthest first, and get them back a group at a time", async () => {
		await componentPage({ builtIns: [], as: "owner" });
		const { scroller, groups, reach, emptied } = laidOut(70, 10);
		await waitFor(() => {
			rest(reach);
			assert.ok(emptied().length > 0);
		});
		// 700 rows down to 400 or fewer, four groups at a time: the last 32.
		assert.deepEqual(
			emptied(),
			Array.from({ length: 32 }, (_, i) => 38 + i),
		);
		assert.equal(scroller.scrollHeight, 35_000, "without their rows at the height they had");
		assert.equal(reach.emptiedWithin(), undefined, "none near");
		// Within 36 viewports: near enough to get the next one's rows back, and not yet in view.
		scroller.scrollTop = 15_700;
		await waitFor(() => assert.equal(reach.emptiedWithin(), 3200));
		reach.fillNearest();
		assert.equal(groups[38]!.childElementCount, 10);
		assert.equal(groups[39]!.childElementCount, 0);
		assert.equal(scroller.scrollHeight, 35_000);
	});

	it("get their rows back at once where the reader jumps, and keep their height until they are in", async () => {
		await componentPage({ builtIns: [], as: "owner" });
		const { scroller, groups, reach, emptied } = laidOut(70, 10);
		await waitFor(() => {
			rest(reach);
			assert.equal(emptied().length, 32);
		});
		scroller.scrollTop = 30_000;
		await waitFor(() => assert.equal(groups[60]!.childElementCount, 10));
		await waitFor(() => assert.equal(groups[60]!.hasAttribute("data-far"), false, "laid out again"));
		assert.equal(groups[50]!.childElementCount, 0, "those further off wait for their turn");
		assert.equal(scroller.scrollHeight, 35_000);
	});

	it("keep the rows a selection holds", async () => {
		await componentPage({ builtIns: [], as: "owner" });
		const { groups, reach, emptied } = laidOut(70, 10);
		const range = document.createRange();
		range.selectNodeContents(groups[65]!);
		range.setEnd(groups[69]!, 1);
		document.getSelection()!.removeAllRanges();
		document.getSelection()!.addRange(range);
		await waitFor(() => {
			rest(reach);
			assert.equal(emptied().length, 32);
		});
		assert.deepEqual(
			emptied(),
			Array.from({ length: 32 }, (_, i) => 33 + i),
		);
	});
});
