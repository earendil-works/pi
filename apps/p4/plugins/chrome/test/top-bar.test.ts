// The desktop's bar (`top-bar.tsx`) in a browser: the wordmark, the switcher, at home no breadcrumb and no View menu;
// the connection and the account's name; one row whatever the names' length (a long one truncates, the page never
// scrolls sideways). Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { child, chromePage, locate, sits } from "./chrome-page.ts";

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

	// Found with Astra's round-1 must 5 (the phone's): the same name widened the desktop's bar too.
	it("keeps one row with a long name, the page never scrolling sideways", async () => {
		await chromePage("anna", async (page, { A }) => {
			const name = "Work".repeat(46);
			await locate(page, A, {}, sits([child(A, name, "test-app.app")]));
			await page.open(`/w/${A}?view=test-app.wide`);
			await page.browser.wait(`document.querySelector("[data-switcher]")?.textContent === ${JSON.stringify(name)}`);
			const sizes = await page.browser.evaluate<{
				switcherEnd: number;
				crumbsStart: number;
				accountEnd: number;
				width: number;
				scrollWidth: number;
			}>(`(() => {
				const box = (selector) => document.querySelector(selector).getBoundingClientRect();
				const page = document.documentElement;
				return {
					switcherEnd: box("[data-switcher]").right,
					crumbsStart: box("[data-crumbs]").left,
					accountEnd: box("[data-account-menu]").right,
					width: page.clientWidth,
					scrollWidth: page.scrollWidth,
				};
			})()`);
			assert.ok(sizes.switcherEnd <= sizes.crumbsStart, JSON.stringify(sizes));
			assert.ok(sizes.accountEnd <= sizes.width, JSON.stringify(sizes));
			assert.equal(sizes.scrollWidth, sizes.width, JSON.stringify(sizes));
		});
	});
});
