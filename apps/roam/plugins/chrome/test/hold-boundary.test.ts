// A page hold's boundary (`hold-boundary.tsx`) in a browser: a hold that throws renders nothing more and is reported;
// the frame and the other holds go on. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { chromePage } from "./chrome-page.ts";

describe("a page hold's boundary", { skip: BROWSER_SKIP }, () => {
	it("keeps the frame and the other holds when one throws, and reports it", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				await page.open(`/w/${pi}/${A}?view=roam-test-app.wide`);
				await page.browser.wait(`document.querySelector("[data-wide]") !== null`);
				await page.browser.wait(`document.querySelector("[data-held]") !== null`);
				const errors = page.browser.errors.splice(0);
				assert.ok(
					errors.some((error) => error.includes("a page hold of hold-probe failed")),
					errors.join("\n"),
				);
			},
			{ plugins: ["test/plugins/hold-probe"] },
		);
	});
});
