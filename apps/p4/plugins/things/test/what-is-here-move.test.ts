// What is here's Move (`what-is-here.tsx`, target §18): a thing living here, let in on and not fixed, moved from its
// disclosure in Here through `MoveDialog` to a workspace below, in a browser on the real store; it leaves Here and lives
// there. Its own file so the mutation check's run of it stays within the limit per file. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { pageWorld } from "./page-world.ts";

describe("What is here's Move", { skip: BROWSER_SKIP }, () => {
	it("Here: a thing's disclosure moves it with MoveDialog to a workspace below; it leaves Here", async () => {
		const w = await pageWorld();
		try {
			const { browser } = w.page;
			const plan = await w.thing("Plan");
			const lab = await w.workspace("Lab", w.team);
			await w.probe("what");
			await browser.click(`[data-things-disclose="${plan}"]`);
			await browser.click(`[data-things-disclosed="${plan}"] [data-things-move-open="${plan}"]`);
			await browser.settled("[data-sheet-frame]");
			// Where it lives now is no destination; Lab below is.
			await w.shows(`[data-things-move-here="${w.team}"][disabled]`);
			await browser.click(`[data-things-move-destination="${lab}"]`);
			await browser.click("[data-things-move-confirm]");
			await browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
			await browser.wait(`document.querySelector('[data-things-row="${plan}"]') === null`);
			const place = await w.store(async (store, ctx) => {
				const [line] = (await store.places.one.page({ thing: plan }, 1, ctx)).items;
				return line?.workspace;
			});
			assert.equal(place, lab, "Here's Move moves it to Lab");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
