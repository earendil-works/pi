// The corner button (`corner-button.tsx`) in a browser: a view that takes the whole page gets no bar, only the corner
// button: on a wide viewport a menu with the crumbs, the View menu's choices and the account's entries; on a phone the
// places sheet with the same. A failed Sign out shows beside the button on a wide viewport (its menu closed on the
// click) and in the sheet on a phone, the page staying signed in; a second click signs out. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, PHONE } from "@earendil-works/p4/v1/testing";
import { at, chromePage, ERROR_TEXT, failSignOut, restoreSignOut, SIGN_OUT_FAILED } from "./chrome-page.ts";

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

	// Astra, ERNDL-1271 round 1, must 2: the desktop corner never showed its action's error.
	it("shows a failed Sign out beside the button on a wide viewport, and signs out on a second click", async () => {
		await chromePage("anna", async (page, { A }) => {
			await page.open(`/w/${A}?view=test-app.whole`);
			await page.browser.wait(`document.querySelector("[data-whole]") !== null`);
			await failSignOut(page, "network");
			await page.browser.click("[data-corner-button]");
			await page.browser.click("[data-corner-popup] [data-account-sign-out]");
			await page.browser.wait(`${ERROR_TEXT} === ${JSON.stringify(SIGN_OUT_FAILED)}`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-corner-popup]") === null`), true);
			assert.equal(await page.browser.evaluate(`document.querySelector(".p4-signed-out") === null`), true);
			await restoreSignOut(page);
			await page.browser.click("[data-corner-button]");
			await page.browser.click("[data-corner-popup] [data-account-sign-out]");
			await page.browser.wait(`document.querySelector(".p4-signed-out") !== null`);
		});
	});

	it("shows a failed Sign out in the places sheet on a phone, and signs out on a second click", async () => {
		await chromePage(
			"anna",
			async (page, { A }) => {
				await page.open(`/w/${A}?view=test-app.whole`);
				await failSignOut(page, 500);
				await page.browser.click("[data-corner-button]");
				await page.browser.click("[data-places-sheet] [data-account-sign-out]");
				await page.browser.wait(`${ERROR_TEXT} === ${JSON.stringify(SIGN_OUT_FAILED)}`);
				assert.equal(await page.browser.evaluate(`document.querySelector("[data-places-sheet]") !== null`), true);
				await restoreSignOut(page);
				await page.browser.click("[data-places-sheet] [data-account-sign-out]");
				await page.browser.wait(`document.querySelector(".p4-signed-out") !== null`);
			},
			{ viewport: PHONE },
		);
	});
});
