// The phone's sheets (`page-sheets.tsx`) in a browser: the places sheet lists where the page is (the inert crumbs as
// text) and the app switcher's entries (links to their destinations, a Ctrl+click the browser's; Pi settings at the
// bottom for an owner, Pi held by the frame), a pick taking the sheet's entry for the new page (no sheet entry left
// behind), Back closing it first; once its close resolves (the history back on its base entry), nothing of it is shown
// or hit-testable, light and dark; the View sheet's "This workspace" choices, and its "This tab" filled by the top
// view's slot (home's app's too, home having no View menu). In an app (ERNDL-1209) the places sheet, a `SheetFrame` drawer,
// keeps out of the top inset and the titlebar area. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, PHONE } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { recordFrames, sentHolds } from "../../things/test/page-world.ts";
import { at, chromePage, clickElsewhere, openPages, ownerPage, pathTo } from "./chrome-page.ts";
import { setTitlebarArea, titlebarAreas } from "./titlebar-area.ts";

describe("the phone's sheets", { skip: BROWSER_SKIP }, () => {
	it("the places sheet: a pick pops it before it goes; Back closes it first", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				await page.open(`/w/${pi}/${A}/${C}?app=test-app.app`);
				await page.browser.click("[data-place]");
				await page.browser.wait(`document.querySelector("[data-places-sheet] [data-crumb]") !== null`);
				// Pi, above Anna's presence, is named as text, never a link.
				assert.equal(
					await page.browser.evaluate(
						`document.querySelector('[data-places-sheet] [data-crumb-inert="${pi}"]')?.closest("a") === null`,
					),
					true,
				);
				await page.browser.back();
				await page.browser.wait(`document.querySelector("[data-places-sheet]") === null`);
				await at(page, `/w/${pi}/${A}/${C}?app=test-app.app`);
				const before = (await page.browser.history()).index;
				await page.browser.click("[data-place]");
				await page.browser.click(`[data-places-sheet] [data-crumb="${A}"]`);
				await at(page, `/w/${pi}/${A}?app=test-app.app`);
				const after = await page.browser.history();
				// The sheet's entry is gone: the navigation is one step, and the last entry.
				assert.equal(after.index, before + 1);
				assert.equal(after.urls.length, before + 2);
			},
			{ viewport: PHONE },
		);
	});

	// Mario on his phone, ERNDL-1271: the sheet's label ("Workspaces" then, "Apps" now) seemed to stay over home after
	// its close.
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
							.find((e) => e.childElementCount === 0 && e.textContent === "Apps")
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
								(e) => e.childElementCount === 0 && e.textContent === "Apps" && e.checkVisibility({ opacityProperty: true }),
							),
							hit: document.elementFromPoint(${label.x}, ${label.y})?.closest("[data-frame]") !== null,
						}))()`),
						{ frames: 0, shown: false, hit: true },
					);
				},
				// A global app the Apps group lists: the test app's is home's, which it leaves out.
				{ viewport: PHONE, colorScheme, plugins: ["test/plugins/test-home"] },
			);
		});
	}

	it("the places sheet keeps out of an app's top inset and titlebar area (ERNDL-1209)", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				await page.open(`/w/${pi}/${A}`);
				await browser.wait(`document.querySelector("[data-place]") !== null`);
				await browser.click("[data-place]");
				await browser.wait(`document.querySelector("[data-places-sheet]") !== null`);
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

	// Astra, round 1, should 7: the app entries' links held `#`, so a copied link was the current page.
	it("the places sheet's app entries are links to their destinations, a tap going there", async () => {
		await chromePage(
			"kim",
			async (page, { pi, A, C }) => {
				await page.open(pathTo([pi, A, C], "?app=test-app.app"));
				await page.browser.click("[data-place]");
				const href = (selector: string) =>
					page.browser.evaluate(`document.querySelector('[data-places-sheet] ${selector}')?.getAttribute("href")`);
				await page.browser.wait(
					`document.querySelector('[data-places-sheet] [data-switcher-app="test-home.launcher"]') !== null`,
				);
				assert.equal(
					await href(`[data-switcher-app="test-home.launcher"]`),
					pathTo([pi, A, C], "?app=test-home.launcher"),
				);
				assert.equal(await href(`[data-switcher-root="${A}"]`), pathTo([pi, A, C], "?app=test-app.app"));
				await page.browser.click(`[data-places-sheet] [data-switcher-app="test-home.launcher"]`);
				await at(page, pathTo([pi, A, C], "?app=test-home.launcher"));
			},
			{ viewport: PHONE, plugins: ["test/plugins/test-home"] },
		);
	});

	// Astra, round 3: the same for the phone's links (a Ctrl+click from a keyboard-and-mouse tablet).
	it("the places sheet leaves a Ctrl+click on an entry to the browser: another tab, this screen unmoved", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const start = pathTo([pi, A, C], "?app=test-app.app");
				await page.open(start);
				await page.browser.click("[data-place]");
				const entry = `[data-places-sheet] [data-switcher-app="test-home.launcher"]`;
				await page.browser.wait(`document.querySelector('${entry}') !== null`);
				const pages = await openPages(page);
				await clickElsewhere(page, entry, "ctrl");
				await eventually(
					() => openPages(page),
					(now) => now === pages + 1,
				).catch(() => {
					throw new Error("a Ctrl+click opened no other tab");
				});
				assert.equal(await page.browser.evaluate("location.pathname + location.search"), start);
				assert.equal(await page.browser.evaluate(`document.querySelector("[data-places-sheet]") !== null`), true);
			},
			{ viewport: PHONE, plugins: ["test/plugins/test-home"] },
		);
	});

	it("the places sheet lists Pi settings below the apps for an owner, a link to Pi's Settings, Pi held by the frame", async () => {
		await ownerPage([], { viewport: PHONE }, async (page) => {
			await recordFrames(page);
			await page.open("/");
			// Pi held as `useWorkspace()` does (`""`): by the frame, with no app to reach, before the sheet opens.
			const piHolds = async () =>
				(await sentHolds(page)).filter(
					({ contract, params }) => contract === "things.workspace" && JSON.parse(params).workspace === "",
				).length;
			await eventually(piHolds, (n) => n === 1);
			await page.browser.click("[data-place]");
			await page.browser.wait(`document.querySelector("[data-places-sheet] [data-switcher-pi]") !== null`);
			// Home first, then the apps (the fresh Pi's Coding once reached), then Pi settings (ERNDL-1507).
			await page.browser.wait(
				`document.querySelector('[data-places-sheet] [data-switcher-app="coding.app"]') !== null`,
			);
			const order = `[...document.querySelectorAll("[data-places-sheet] :is([data-switcher-home], [data-switcher-group], [data-switcher-pi])")].map((e) => e.hasAttribute("data-switcher-pi") ? "pi" : e.hasAttribute("data-switcher-home") ? "home" : "group").join(" ")`;
			assert.equal(await page.browser.evaluate(order), "home group pi");
			assert.match(
				await page.browser.evaluate<string>(
					`document.querySelector("[data-places-sheet] [data-switcher-pi]").getAttribute("href")`,
				),
				/^\/w\/[^/?]+\/settings$/,
			);
			assert.equal(await piHolds(), 1);
		});
	});

	it("the View sheet: This workspace's choices, and This tab from the top view's slot", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				await page.open(`/w/${pi}/${A}?view=test-app.tabs`);
				await page.browser.click("[data-view-button]");
				await page.browser.wait(`document.querySelector("[data-view-sheet-tab] [data-slot='tabs']") !== null`);
				await page.browser.click(`[data-view-sheet-workspace] [data-view-choice="view:test-app.wide"]`);
				await at(page, `/w/${pi}/${A}?view=test-app.wide`);
				await page.open("/");
				await page.browser.click("[data-view-button]");
				await page.browser.wait(`document.querySelector("[data-view-sheet-tab] [data-slot='global']") !== null`);
				assert.equal(
					await page.browser.evaluate(`document.querySelector("[data-view-sheet-workspace]") === null`),
					true,
				);
			},
			{ viewport: PHONE },
		);
	});
});
