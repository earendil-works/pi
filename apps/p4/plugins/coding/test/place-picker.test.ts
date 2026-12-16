// The start screen's Where (`place-picker.tsx`) in a browser, at both widths: its picker frame (a popover on a desktop,
// a sheet on a phone) opens with its search focused on a desktop only (a phone's keyboard would rise), and closes by
// Escape on a desktop, by Back on a phone, the page left on its entry. Its list, search, pick and history moves on page
// stand-ins: `place-picker.stand-ins.test.tsx` (ERNDL-1768, ERNDL-1738). Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";

describe("the start screen's Where", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`opens with its search focused on a desktop only, and closes on the page's entry (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				await w.page.open(w.at([w.pi]));
				await browser.wait(`document.querySelector('[data-coding-where="${w.pi}"]')?.textContent === "Global"`);
				const before = await browser.history();
				await browser.click("[data-coding-where]");
				await browser.wait(
					`document.querySelector("[data-coding-where-popup] [data-coding-where-query]") !== null`,
				);
				const focused = await browser.evaluate<boolean>(
					`document.activeElement === document.querySelector("[data-coding-where-query]")`,
				);
				assert.equal(focused, !viewport.phone, "the search takes the focus on a desktop only");
				if (viewport.phone) {
					// A sheet: Back closes it, the start screen stays.
					await browser.back();
					await browser.wait(`document.querySelector("[data-coding-where-popup]") === null`);
				} else {
					await browser.escape();
					await browser.wait(`document.querySelector("[data-coding-where-popup]") === null`);
				}
				await browser.wait(`document.querySelector('[data-coding-where="${w.pi}"]') !== null`);
				const after = await browser.history();
				// Back off a phone's sheet leaves its entry ahead, as Back does.
				assert.equal(after.index, before.index, "the picker leaves the page on its entry");
				assert.equal(after.urls[after.index], before.urls[before.index]);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
