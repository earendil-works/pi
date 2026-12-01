// The frame (`frame.tsx`) in a browser: the page host asked once, the bar around the main area, the view keeping its
// place; `/me` and an unknown path the chrome's own; home without a home view says there is nothing yet. (The page's
// holds across navigations: `workspace-switcher.test.ts`, `hold-boundary.test.ts`.) Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, openPage } from "@earendil-works/p4/v1/testing";
import { at, chromePage } from "./chrome-page.ts";

describe("the frame", { skip: BROWSER_SKIP }, () => {
	it("shows the bar around the page's view", async () => {
		await chromePage("anna", async (page, { A, C }) => {
			await page.open(`/w/${A}/${C}?view=test-app.app`);
			await page.browser.wait(`document.querySelector("[data-top-bar]") !== null`);
			await page.browser.wait(`document.querySelector("[data-child-pane]") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-frame]").dataset.frame`), "target");
		});
	});

	it("draws /me and an unknown path itself", async () => {
		await chromePage("anna", async (page) => {
			await page.open("/me");
			await page.browser.wait(`document.querySelector("[data-me]") !== null`);
			await page.open("/me/elsewhere");
			await page.browser.wait(`document.querySelector("[data-note='notFound']") !== null`);
			await at(page, "/me/elsewhere");
		});
	});

	it("says there is nothing yet at home when no home view is registered", async () => {
		const page = await openPage(
			{
				plugins: ["test/plugins/things-fixtures"],
				as: { kind: "person", id: "anna", name: "anna" },
				viewport: DESKTOP,
			},
			context,
		);
		try {
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-note='nothingToShow']") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-frame]").dataset.frame`), "home");
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
