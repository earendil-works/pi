// The phone's bar (`phone-bar.tsx`) in a browser: the owner's name as its place (Home at home) with a chevron, the View
// button only when the View sheet has something (a slot mounted or a View menu), the account as an icon opening the
// account sheet (its own page, Sign out), no connection chip while connected; every button a touch target of at least
// 44 px, and the sheets' entries too; a long name truncates within the bar, whole as the place's text, and the page
// never scrolls sideways. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, PHONE } from "@earendil-works/p4/v1/testing";
import { child, chromePage, locate, sits } from "./chrome-page.ts";

/** The elements `selector` names whose box is under 44 px either way: a touch target too small. */
const SMALL_TARGETS = (selector: string) => `[...document.querySelectorAll(${JSON.stringify(selector)})]
	.map((element) => [element.textContent || element.getAttribute("aria-label"), element.getBoundingClientRect()])
	.filter(([, box]) => box.width < 44 || box.height < 44)
	.map(([name, box]) => name + ": " + Math.round(box.width) + "x" + Math.round(box.height))`;

describe("the phone's bar", { skip: BROWSER_SKIP }, () => {
	it("names the owner, shows the View button only with something to show, icons for the rest", async () => {
		await chromePage(
			"anna",
			async (page, { A, C }) => {
				await page.open(`/w/${A}/${C}?view=test-app.app`);
				await page.browser.wait(`document.querySelector("[data-place]")?.textContent === "Child"`);
				await page.browser.wait(`document.querySelector("[data-view-button]") !== null`);
				await page.browser.wait(`document.querySelector("[data-connection]") === null`);
				assert.equal(
					await page.browser.evaluate(`document.querySelector("[data-account-menu]").getAttribute("aria-label")`),
					"Account",
				);
				// Mario on his phone, ERNDL-1271: 24 px icons, a place that read as a link, the account a desktop popup.
				assert.equal(await page.browser.evaluate(`document.querySelector("[data-place] svg") !== null`), true);
				assert.deepEqual(await page.browser.evaluate(SMALL_TARGETS("[data-top-bar] button")), []);
				await page.browser.click("[data-account-menu]");
				await page.browser.wait(`document.querySelector("[data-sheet-frame] [data-account-me]") !== null`);
				assert.deepEqual(
					await page.browser.evaluate(
						SMALL_TARGETS("[data-sheet-frame] a, [data-sheet-frame] [data-account-sign-out]"),
					),
					[],
				);
				await page.browser.click("[data-sheet-close]");
				await page.browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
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

	// Astra, ERNDL-1271 round 1, must 5: a 184-character name widened the page to 1934 px.
	it("truncates a long name within the bar, keeping it whole as the place's name", async () => {
		await chromePage(
			"anna",
			async (page, { A }) => {
				const name = "Work".repeat(46);
				await locate(page, A, {}, sits([child(A, name, "test-app.app")]));
				await page.open(`/w/${A}?view=test-app.wide`);
				await page.browser.wait(`document.querySelector("[data-place]")?.textContent === ${JSON.stringify(name)}`);
				const sizes = await page.browser.evaluate<{
					placeEnd: number;
					viewStart: number;
					width: number;
					scrollWidth: number;
				}>(`(() => {
					const place = document.querySelector("[data-place]").getBoundingClientRect();
					const view = document.querySelector("[data-view-button]").getBoundingClientRect();
					const page = document.documentElement;
					return { placeEnd: place.right, viewStart: view.left, width: page.clientWidth, scrollWidth: page.scrollWidth };
				})()`);
				assert.ok(sizes.placeEnd <= sizes.viewStart, JSON.stringify(sizes));
				assert.equal(sizes.scrollWidth, sizes.width, JSON.stringify(sizes));
			},
			{ viewport: PHONE },
		);
	});
});
