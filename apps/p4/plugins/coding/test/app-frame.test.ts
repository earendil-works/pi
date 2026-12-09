// The app's frame (`app-frame.tsx`, Astra's round-1 cases): the phone's drawer opens at the left edge; widening the
// viewport with it open closes it through its sheet, so no invisible sheet keeps a history entry; a swipe opening it
// takes the focus from the composer behind (a phone's caret handle would float over the drawer).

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
			await w.page.open(w.at([w.pi, w.p3]));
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

	it("takes the focus from the main area's field when a swipe opens the drawer (phone)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			await w.page.open("/?app=pi.coding.app");
			const field = "[data-coding-start-composer] [data-message]";
			await browser.wait(`document.querySelector(${JSON.stringify(field)}) !== null`);
			await browser.evaluate(`document.querySelector(${JSON.stringify(field)}).focus()`);
			await browser.wait(`document.activeElement === document.querySelector(${JSON.stringify(field)})`);
			// In headless Chromium the focus also leaves as the chrome takes it for the drawer's history entry, so this pins
			// the outcome a phone needs, not the frame's own blur (a phone's caret handle stayed: checked on the device).
			await browser.swipe(100, 600, 380, 600);
			await browser.wait(`document.querySelector("[data-coding-drawer]") !== null`);
			await browser.wait(`!document.querySelector("[data-coding-app] > main")?.contains(document.activeElement)`);
		} finally {
			await w.close();
		}
	});

	it("closes the drawer when the viewport widens, leaving its history entry (phone, then desktop)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3]));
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
