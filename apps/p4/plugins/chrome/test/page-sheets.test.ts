// The phone's sheets (`page-sheets.tsx`) in a browser: the places sheet lists where the page is and the person's
// topmost workspaces, a pick popping the sheet's entry before it goes (no sheet entry left behind), Back closing it
// first; the View sheet's "This workspace" choices, and its "This tab" filled by the top view's slot. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, PHONE } from "@earendil-works/p4/v1/testing";
import { at, chromePage } from "./chrome-page.ts";

describe("the phone's sheets", { skip: BROWSER_SKIP }, () => {
	it("the places sheet: a pick pops it before it goes; Back closes it first", async () => {
		await chromePage(
			"anna",
			async (page, { A, C }) => {
				await page.open(`/w/${A}/${C}?view=test-app.app`);
				await page.browser.click("[data-place]");
				await page.browser.wait(`document.querySelector("[data-places-sheet] [data-crumb]") !== null`);
				await page.browser.back();
				await page.browser.wait(`document.querySelector("[data-places-sheet]") === null`);
				await at(page, `/w/${A}/${C}?view=test-app.app`);
				const before = (await page.browser.history()).index;
				await page.browser.click("[data-place]");
				await page.browser.click(`[data-places-sheet] [data-crumb="${A}"]`);
				await at(page, `/w/${A}?view=test-app.app`);
				const after = await page.browser.history();
				// The sheet's entry is gone: the navigation is one step, and the last entry.
				assert.equal(after.index, before + 1);
				assert.equal(after.urls.length, before + 2);
			},
			{ viewport: PHONE },
		);
	});

	it("the View sheet: This workspace's choices, and This tab from the top view's slot", async () => {
		await chromePage(
			"anna",
			async (page, { A }) => {
				await page.open(`/w/${A}?view=test-app.tabs`);
				await page.browser.click("[data-view-button]");
				await page.browser.wait(`document.querySelector("[data-view-sheet-tab] [data-slot='tabs']") !== null`);
				await page.browser.click(`[data-view-sheet-workspace] [data-view-choice="view:test-app.wide"]`);
				await at(page, `/w/${A}?view=test-app.wide`);
				await page.open("/");
				await page.browser.click("[data-view-button]");
				await page.browser.wait(`document.querySelector("[data-view-sheet-tab] [data-slot='home']") !== null`);
				assert.equal(
					await page.browser.evaluate(`document.querySelector("[data-view-sheet-workspace]") === null`),
					true,
				);
			},
			{ viewport: PHONE },
		);
	});
});
