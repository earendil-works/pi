// The view's boundary (`view-boundary.tsx`) in a browser: a view that throws shows a sentence in its place, the error's
// text folded below, the bar staying, and is reported; another address renders afresh. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { chromePage } from "./chrome-page.ts";

describe("the view's boundary", { skip: BROWSER_SKIP }, () => {
	it("shows a view's error in its place, keeps the bar, and starts afresh at another address", async () => {
		await chromePage("anna", async (page, { pi, A }) => {
			await page.open(`/w/${pi}/${A}?view=p4-test-app.throws`);
			await page.browser.wait(`document.querySelector("[data-view-error]") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-top-bar]") !== null`), true);
			assert.ok((await page.browser.text("[data-view-error]")).includes("This view stopped with an error."));
			await page.browser.click("[data-switcher]");
			await page.browser.click("[data-switcher-home]");
			await page.browser.wait(`document.querySelector("[data-app='p4-test-app.global']") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-view-error]") === null`), true);
			// The boundary reports it (Opus, ERNDL-1271 round 1, N6), React logs what it caught; nothing else.
			const errors = page.browser.errors.splice(0);
			assert.ok(
				errors.some((error) => error.includes("chrome: the page's view failed")),
				errors.join("\n"),
			);
			assert.ok(
				errors.every((error) => error.includes("the test app's view threw")),
				errors.join("\n"),
			);
		});
	});
});
