// The phone's bar (`phone-bar.tsx`) in a browser: the app switcher (π and the drawing app's title), the account as an
// icon opening the account sheet (its own page, Sign out), no connection chip while connected; every button a touch
// target of at least 44 px (π and the switcher's trigger 40 px, a row's height), and the sheets' entries too; a long
// workspace name is the page's title's, truncated within it, and the page never scrolls sideways. ⋯ on a phone:
// `title-bar-more.test.ts`. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, PHONE } from "@earendil-works/p4/v1/testing";
import { chromePage } from "./chrome-page.ts";

/**
 * The elements `selector` names whose box is under `least` px either way (44: a touch target; 40: a row's height, the
 * switcher's π and trigger as the rail's rows): too small.
 */
const SMALL_TARGETS = (selector: string, least = 44) => `[...document.querySelectorAll(${JSON.stringify(selector)})]
	.map((element) => [element.textContent || element.getAttribute("aria-label"), element.getBoundingClientRect()])
	.filter(([, box]) => box.width < ${least} || box.height < ${least})
	.map(([name, box]) => name + ": " + Math.round(box.width) + "x" + Math.round(box.height))`;

describe("the phone's bar", { skip: BROWSER_SKIP }, () => {
	it("names the app, icons for the rest", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				await page.open(`/w/${pi}/${A}/${C}?app=p4-test-app.global`);
				await page.browser.wait(`document.querySelector("[data-switcher]")?.textContent === "Global"`);
				await page.browser.wait(`document.querySelector("[data-connection]") === null`);
				assert.equal(
					await page.browser.evaluate(`document.querySelector("[data-account-menu]").getAttribute("aria-label")`),
					"Account",
				);
				// Mario on his phone, ERNDL-1271: 24 px icons, the account a desktop popup.
				assert.deepEqual(
					await page.browser.evaluate(SMALL_TARGETS("[data-top-bar] button:not([data-switcher], [hidden])")),
					[],
				);
				assert.deepEqual(
					await page.browser.evaluate(SMALL_TARGETS("[data-top-bar] [data-switcher], [data-switcher-pi]", 40)),
					[],
				);
				await page.browser.click("[data-account-menu]");
				await page.browser.wait(`document.querySelector("[data-sheet-frame] [data-account-me]") !== null`);
				assert.deepEqual(
					await page.browser.evaluate(
						SMALL_TARGETS("[data-sheet-frame] a, [data-sheet-frame] [data-account-sign-out]"),
					),
					[],
				);
				await page.browser.click("[data-sheet-close]");
				await page.browser.wait(
					`document.querySelector("[data-sheet-frame]") === null && history.state?.p4sheet === undefined`,
				);
			},
			{ viewport: PHONE },
		);
	});

	// Astra, ERNDL-1271 round 1, must 5: a 184-character name widened the page to 1934 px.
	it("keeps a long name to the page's title row, truncated within it, the bar naming only the app", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }, writes) => {
				const name = "Work".repeat(46);
				await writes.rename(A, name);
				await page.open(`/w/${pi}/${A}?view=p4-test-app.wide`);
				await page.browser.wait(
					`document.querySelector("[data-target-title]")?.textContent.includes(${JSON.stringify(name)})`,
				);
				assert.equal(await page.browser.text("[data-switcher]"), "Apps");
				const sizes = await page.browser.evaluate<{
					titleEnd: number;
					width: number;
					scrollWidth: number;
				}>(`(() => {
					const title = document.querySelector("[data-target-title]").getBoundingClientRect();
					const page = document.documentElement;
					return { titleEnd: title.right, width: page.clientWidth, scrollWidth: page.scrollWidth };
				})()`);
				assert.ok(sizes.titleEnd <= sizes.width, JSON.stringify(sizes));
				assert.equal(sizes.scrollWidth, sizes.width, JSON.stringify(sizes));
			},
			{ viewport: PHONE },
		);
	});
});
