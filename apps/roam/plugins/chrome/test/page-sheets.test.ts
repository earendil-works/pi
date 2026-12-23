// The phone's apps sheet (`page-sheets.tsx`, the corner button's over a whole-page view) in a browser: a pick (the
// person's own modal route) taking the sheet's entry for the new page (no sheet entry left behind), Back closing it
// first; once its close resolves (the history back on its base entry), nothing of it is shown or hit-testable, light
// and dark; a new-tab click on an entry the browser's with the sheet left open (its entries' links and Pi held by the
// frame: `page-sheets.component.test.tsx`, ERNDL-1768). In an app (ERNDL-1209) the sheet, a `SheetFrame` drawer, keeps
// out of the top inset and the titlebar area. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { setTitlebarArea, titlebarAreas } from "../../../test/titlebar-area.ts";
import { eventually } from "../../../test/until.ts";
import { at, chromePage, clickElsewhere, meOver, openPages, pathTo } from "./chrome-page.ts";

describe("the phone's sheets", { skip: BROWSER_SKIP }, () => {
	it("the apps sheet: a pick pops it before it goes; Back closes it first", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const start = pathTo([pi, A, C], "?view=roam-test-app.whole");
				await page.open(start);
				await page.browser.click(`[data-corner-button="phone"]`);
				await page.browser.wait(`document.querySelector("[data-apps-sheet] [data-account-me]") !== null`);
				await page.browser.back();
				await page.browser.wait(`document.querySelector("[data-apps-sheet]") === null`);
				await at(page, start);
				const before = (await page.browser.history()).index;
				await page.browser.click(`[data-corner-button="phone"]`);
				await page.browser.click(`[data-apps-sheet] [data-account-me]`);
				await at(page, meOver(start));
				await page.browser.wait(`document.querySelector("[data-me]") !== null`);
				const after = await page.browser.history();
				// The sheet's entry is gone: the navigation is one step, and the last entry.
				assert.equal(after.index, before + 1);
				assert.equal(after.urls.length, before + 2);
			},
			{ viewport: PHONE },
		);
	});

	// Mario on his phone, ERNDL-1271: a sheet's label seemed to stay over home after its close.
	for (const colorScheme of ["light", "dark"] as const) {
		it(`the apps sheet leaves nothing shown or hit-testable once its close resolves (${colorScheme})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A, C }) => {
					await page.open(pathTo([pi, A, C], "?view=roam-test-app.whole"));
					await page.browser.wait(`document.querySelector('[data-corner-button="phone"]') !== null`);
					const before = (await page.browser.history()).index;
					await page.browser.click(`[data-corner-button="phone"]`);
					await page.browser.wait(`document.querySelector("[data-apps-sheet] [data-account-me]") !== null`);
					await page.browser.settled(`[data-sheet-frame="drawer"]`);
					const label = await page.browser.evaluate<{ x: number; y: number }>(`(() => {
						const box = document.querySelector("[data-apps-sheet] [data-account-me]").getBoundingClientRect();
						return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
					})()`);
					await page.browser.click("[data-sheet-close]");
					await page.browser.wait(`history.state?.roamSheet === undefined`);
					assert.equal((await page.browser.history()).index, before);
					assert.deepEqual(
						await page.browser.evaluate(`(() => ({
							frames: document.querySelectorAll("[data-sheet-frame]").length,
							shown: [...document.querySelectorAll("body *")].some(
								(e) => e.childElementCount === 0 && e.textContent === "Your settings" && e.checkVisibility({ opacityProperty: true }),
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

	it("the apps sheet keeps out of an app's top inset and titlebar area (ERNDL-1209)", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const { browser } = page;
				await page.open(pathTo([pi, A, C], "?view=roam-test-app.whole"));
				await browser.click(`[data-corner-button="phone"]`);
				await browser.wait(`document.querySelector("[data-apps-sheet]") !== null`);
				const drawer = '[data-sheet-frame="drawer"]';
				await browser.settled(drawer);
				// The apps' areas, the top inset their bottom; then the two apart, each order (Opus and Astra, round 1
				// of the port: equal, either operand of the rule could go).
				const cases = [
					...[undefined, ...titlebarAreas(PHONE.width)].map((area) => ({ area, inset: undefined })),
					{ area: { x: 0, y: 0, width: PHONE.width, height: 30 }, inset: 70 },
					{ area: { x: 0, y: 0, width: PHONE.width, height: 50 }, inset: 10 },
				];
				for (const { area, inset } of cases) {
					await setTitlebarArea(browser, area, inset);
					await browser.settled(drawer);
					const box = await browser.box(drawer);
					const top = area === undefined ? 0 : Math.max(inset ?? 0, area.y + area.height);
					const at = `area ${JSON.stringify(area)}, inset ${inset}`;
					assert.deepEqual([box.y, box.y + box.height], [top, PHONE.height], at);
				}
			},
			{ viewport: PHONE },
		);
	});

	// Astra, round 3: the same for the phone's links (a Ctrl+click from a keyboard-and-mouse tablet): the link opens in
	// another tab and the sheet stays open.
	it("the apps sheet leaves a new-tab click on an entry to the browser: another tab, the sheet still open", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const start = pathTo([pi, A, C], "?view=roam-test-app.whole");
				await page.open(start);
				await page.browser.click(`[data-corner-button="phone"]`);
				const entry = `[data-apps-sheet] [data-switcher-app="roam-test-home.launcher"]`;
				// Aimed once the sheet is in place and the entry at its place, its link C's arrival address.
				await page.browser.wait(
					`document.querySelector('${entry}')?.getAttribute("href") === ${JSON.stringify(`/at/w/${C}?app=roam-test-home.launcher`)}`,
				);
				await page.browser.settled(`[data-sheet-frame="drawer"]`);
				const pages = await openPages(page);
				await clickElsewhere(page, entry, "new-tab");
				await eventually(
					() => openPages(page),
					(now) => now === pages + 1,
				).catch(() => {
					throw new Error("a new-tab click opened no other tab");
				});
				assert.equal(await page.browser.evaluate("location.pathname + location.search"), start);
				assert.equal(await page.browser.evaluate(`document.querySelector("[data-apps-sheet]") !== null`), true);
			},
			{ viewport: PHONE, plugins: ["test/plugins/test-home"] },
		);
	});
});
