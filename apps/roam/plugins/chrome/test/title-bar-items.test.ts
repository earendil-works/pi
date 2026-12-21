// The title bar's items (`title-bar-items.tsx`, `title-bar.tsx`) in a browser, with the test app's `roam-test-app.filled`
// filling the bar: the Pi mark to Home starts the row, the screen's items after it, the chrome's end items (the
// account) at its end, at both widths. The items' rules (tree order, a content change staying in its item, a screen's
// items going with it, none of a hosted view) are `title-bar-items.stand-ins.test.tsx`'s (ERNDL-1768); the fold,
// `title-bar-fold.test.ts`. Where the bar sits in an app's window: `frame.test.ts`. Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { TestFilledApp } from "../../../test/plugins/test-app/contract.ts";
import { chromePage } from "./chrome-page.ts";

/** A page expression: whether `selector` matches an element that is drawn and visible. */
const shown = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

/** A page expression: where the bar's content starts and ends (px), inside its padding. */
const CONTENT = `(() => {
	const bar = document.querySelector("[data-top-bar]");
	const box = bar.getBoundingClientRect();
	const style = getComputedStyle(bar);
	return { start: box.left + parseFloat(style.paddingInlineStart), end: box.right - parseFloat(style.paddingInlineEnd) };
})()`;

describe("the title bar's items", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`starts the row with the Pi mark, then a screen's items, the end items at its end (${form})`, async () => {
			await chromePage(
				"anna",
				async (page) => {
					const { browser } = page;
					await page.open(`/?app=${TestFilledApp}`);
					await browser.wait(shown("[data-title-bar] [data-filled-action]"));
					// The account draws once the person's hold answers, which may come after the screen's.
					await browser.wait(shown("[data-title-bar] [data-account]"));
					const content = await browser.evaluate<{ start: number; end: number }>(CONTENT);
					const home = await browser.box("[data-top-bar] [data-title-bar-home]");
					const first = await browser.box("[data-title-bar] [data-filled-bar]");
					const action = await browser.box("[data-title-bar] [data-filled-action]");
					const end = await browser.box('[data-title-bar-slot="end"]');
					// In a browser tab the Pi mark to Home starts the row (`title-bar.tsx` `HomeMark`).
					assert.equal(Math.round(home.x), Math.round(content.start), "the Pi mark starts the row");
					assert.ok(first.x >= home.x + home.width, "the items after the Pi mark");
					assert.ok(action.x >= first.x + first.width, "in tree order");
					assert.ok(end.x >= action.x + action.width, "the end items after them");
					assert.equal(Math.round(end.x + end.width), Math.round(content.end), "the account at the row's end");
					assert.deepEqual(browser.errors, []);
				},
				{ viewport },
			);
		});
	}
});
