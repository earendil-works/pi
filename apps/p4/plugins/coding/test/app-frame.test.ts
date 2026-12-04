// The app's frame (`app-frame.tsx`, Astra's round-1 cases): the phone's drawer opens at the left edge; widening the
// viewport with it open closes it through its sheet, so no invisible sheet keeps a history entry.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { frames } from "../../transcript/test/page-tools.ts";
import { codingWorld } from "./world.ts";

describe("the app's frame", { skip: BROWSER_SKIP }, () => {
	it("opens the drawer at the left edge (phone)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.coding, w.p3]));
			await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
			await browser.click("[data-coding-rail-open]");
			await browser.wait(`document.querySelector("[data-coding-drawer]") !== null`);
			await browser.evaluate(
				"Promise.all(document.getAnimations().filter((a) => a.effect.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {})))",
			);
			const box = await browser.box("[data-coding-drawer]");
			assert.ok(Math.abs(box.x) < 2, `the drawer at x ${box.x}`);
		} finally {
			await w.close();
		}
	});

	it("closes the drawer when the viewport widens, leaving its history entry (phone, then desktop)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.coding, w.p3]));
			await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
			const base = (await browser.history()).index;
			await browser.click("[data-coding-rail-open]");
			await browser.wait(`document.querySelector("[data-coding-drawer]") !== null`);
			await browser.size(DESKTOP);
			await browser.wait(`document.querySelector("[data-coding-sidebar]") !== null`);
			await browser.wait(`history.state?.p4sheet === undefined`);
			await frames(browser);
			assert.equal((await browser.history()).index, base);
			assert.equal(await browser.evaluate(`document.querySelector("[data-coding-drawer]") === null`), true);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
