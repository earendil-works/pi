// The corner button (`corner-button.tsx`) in a browser: a view that takes the whole page gets no bar, only the corner
// button: on a wide viewport a menu with the crumbs, the View menu's choices and the account's entries; on a phone the
// places sheet with the same. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, PHONE } from "@earendil-works/p4/v1/testing";
import { at, chromePage } from "./chrome-page.ts";

describe("the corner button", { skip: BROWSER_SKIP }, () => {
	it("stands alone over a whole-page view: crumbs, the View menu's choices and the account in its menu", async () => {
		await chromePage("anna", async (page, { A }) => {
			await page.open(`/w/${A}?view=test-app.whole`);
			await page.browser.wait(`document.querySelector("[data-whole]") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-top-bar]") === null`), true);
			await page.browser.click("[data-corner-button]");
			await page.browser.wait(`document.querySelector("[data-corner-popup] [data-crumb]") !== null`);
			await page.browser.wait(`document.querySelector("[data-corner-popup] [data-account-sign-out]") !== null`);
			await page.browser.click(`[data-corner-popup] [data-view-choice="view:test-app.wide"]`);
			await at(page, `/w/${A}?view=test-app.wide`);
			await page.browser.wait(`document.querySelector("[data-top-bar]") !== null`);
		});
	});

	it("opens the places sheet on a phone, with the account's entries", async () => {
		await chromePage(
			"anna",
			async (page, { A }) => {
				await page.open(`/w/${A}?view=test-app.whole`);
				await page.browser.click("[data-corner-button]");
				await page.browser.wait(`document.querySelector("[data-places-sheet] [data-account-me]") !== null`);
				await page.browser.back();
				await page.browser.wait(`document.querySelector("[data-places-sheet]") === null`);
				await at(page, `/w/${A}?view=test-app.whole`);
			},
			{ viewport: PHONE },
		);
	});
});
