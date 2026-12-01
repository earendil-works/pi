// The phone's bar (`phone-bar.tsx`) in a browser: the owner's name as its place (Home at home), the View button only
// when the View sheet has something (a slot mounted or a View menu), the connection and the account as icons. Skipped
// without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, PHONE } from "@earendil-works/p4/v1/testing";
import { chromePage, locate } from "./chrome-page.ts";

describe("the phone's bar", { skip: BROWSER_SKIP }, () => {
	it("names the owner, shows the View button only with something to show, icons for the rest", async () => {
		await chromePage(
			"anna",
			async (page, { A, C }) => {
				await page.open(`/w/${A}/${C}?view=test-app.app`);
				await page.browser.wait(`document.querySelector("[data-place]")?.textContent === "Child"`);
				await page.browser.wait(`document.querySelector("[data-view-button]") !== null`);
				assert.equal(
					await page.browser.evaluate(`document.querySelector("[data-connection]").getAttribute("aria-label")`),
					"Connected",
				);
				assert.equal(
					await page.browser.evaluate(`document.querySelector("[data-account-menu]").getAttribute("aria-label")`),
					"Account",
				);
				await locate(
					page,
					A,
					{ person: "kim" },
					{
						kind: "ready",
						placement: "people",
						path: [],
						row: {
							party: { kind: "person", person: "kim" },
							key: "person:kim",
							label: "Kim",
							sort: "kim",
							from: { kind: "here" },
							hidden: false,
						},
					},
				);
				await page.open(`/w/${A}/p/kim`);
				await page.browser.wait(`document.querySelector("[data-person='kim']") !== null`);
				assert.equal(await page.browser.evaluate(`document.querySelector("[data-view-button]") === null`), true);
			},
			{ viewport: PHONE },
		);
	});
});
