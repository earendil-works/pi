// The phone's sheets (`page-sheets.tsx`) in a browser: the places sheet lists where the page is and the person's
// topmost workspaces, a pick popping the sheet's entry before it goes (no sheet entry left behind), Back closing it
// first; once its close resolves (the history back on its base entry), nothing of it is shown or hit-testable, light
// and dark; the View sheet's "This workspace" choices, and its "This tab" filled by the top view's slot. Skipped without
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

	// Mario on his phone, ERNDL-1271 (D593): the sheet's "Workspaces" label seemed to stay over home after its close.
	for (const colorScheme of ["light", "dark"] as const) {
		it(`the places sheet leaves nothing shown or hit-testable once its close resolves (${colorScheme})`, async () => {
			await chromePage(
				"anna",
				async (page) => {
					await page.open("/");
					await page.browser.wait(`document.querySelector("[data-place]") !== null`);
					const before = (await page.browser.history()).index;
					await page.browser.click("[data-place]");
					await page.browser.wait(`document.querySelector("[data-places-sheet]") !== null`);
					const label = await page.browser.evaluate<{ x: number; y: number }>(`(() => {
						const box = [...document.querySelectorAll("[data-places-sheet] *")]
							.find((e) => e.childElementCount === 0 && e.textContent === "Workspaces")
							.getBoundingClientRect();
						return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
					})()`);
					await page.browser.click("[data-sheet-close]");
					await page.browser.wait(`history.state?.p4sheet === undefined`);
					assert.equal((await page.browser.history()).index, before);
					assert.deepEqual(
						await page.browser.evaluate(`(() => ({
							frames: document.querySelectorAll("[data-sheet-frame]").length,
							shown: [...document.querySelectorAll("body *")].some(
								(e) => e.childElementCount === 0 && e.textContent === "Workspaces" && e.checkVisibility({ opacityProperty: true }),
							),
							hit: document.elementFromPoint(${label.x}, ${label.y})?.closest("[data-frame]") !== null,
						}))()`),
						{ frames: 0, shown: false, hit: true },
					);
				},
				{ viewport: PHONE, colorScheme },
			);
		});
	}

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
