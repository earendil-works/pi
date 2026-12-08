// The top bar's slot (`top-bar-slot.tsx`) in a browser: nothing of it on a wide viewport; on a phone its children only
// in the open View sheet's "This tab", gone with the sheet; only the page's top view fills it, a hosted view's own slot
// (a tabs host nested in a tab) never. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, PHONE } from "@earendil-works/p4/v1/testing";
import { chromePage } from "./chrome-page.ts";

const SLOT = `document.querySelector("[data-slot='tabs']")`;

describe("the top bar's slot", { skip: BROWSER_SKIP }, () => {
	it("renders nothing on a wide viewport", async () => {
		await chromePage("anna", async (page, { pi, A }) => {
			await page.open(`/w/${pi}/${A}?view=p4-test-app.tabs`);
			await page.browser.wait(`document.querySelector("[data-tabs]") !== null`);
			assert.equal(await page.browser.evaluate(`${SLOT} === null`), true);
		});
	});

	it("renders into the open View sheet on a phone, and goes with it", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				await page.open(`/w/${pi}/${A}?view=p4-test-app.tabs`);
				await page.browser.wait(`document.querySelector("[data-tabs]") !== null`);
				assert.equal(await page.browser.evaluate(`${SLOT} === null`), true);
				await page.browser.click("[data-view-button]");
				await page.browser.wait(`${SLOT}?.closest("[data-view-sheet-tab]") !== null`);
				await page.browser.back();
				await page.browser.wait(`${SLOT} === null`);
			},
			{ viewport: PHONE },
		);
	});

	// Astra, ERNDL-1271 round 1, must 4: both hosts' controls filled "This tab".
	it("holds only the top view's controls, not a hosted view's own", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				await page.open(`/w/${pi}/${A}/-/${C}~p4-test-app.tabs?view=p4-test-app.tabs`);
				await page.browser.wait(`document.querySelectorAll("[data-tabs]").length === 2`);
				await page.browser.click("[data-view-button]");
				await page.browser.wait(`document.querySelector("[data-view-sheet-tab] [data-slot-tab]") !== null`);
				const slots = await page.browser.evaluate<string[]>(
					`[...document.querySelectorAll("[data-view-sheet-tab] [data-slot-tab]")].map((slot) => slot.dataset.slotTab)`,
				);
				// The top host's focused tab; the nested host in it focuses nothing of its own.
				assert.deepEqual(slots, [C]);
			},
			{ viewport: PHONE },
		);
	});
});
