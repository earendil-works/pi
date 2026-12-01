// The desktop's bar (`top-bar.tsx`) in a browser: the wordmark, the switcher, at home no breadcrumb and no View menu;
// the connection and the account's name. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { chromePage } from "./chrome-page.ts";

describe("the desktop's bar", { skip: BROWSER_SKIP }, () => {
	it("at home: the wordmark, the switcher on Home, no breadcrumb, no View menu, the account's name", async () => {
		await chromePage("anna", async (page) => {
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-switcher]")?.textContent === "Home"`);
			assert.ok((await page.browser.text("[data-top-bar]")).startsWith("Pi"));
			assert.equal(
				await page.browser.evaluate(`document.querySelector("[data-crumbs], [data-view-menu]") === null`),
				true,
			);
			await page.browser.wait(`document.querySelector("[data-account-menu]")?.textContent === "anna"`);
			await page.browser.wait(`document.querySelector("[data-connection]")?.textContent === "Connected"`);
		});
	});
});
