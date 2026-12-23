// The phone's bar (`phone-bar.tsx`) in a browser: the account as an initial at the bar's end linking to the person's own
// modal route (its sections, Sign out), no connection icon while connected; every button and the account a touch
// target of at least 44 px, and the modal route's rows too. What the bar leaves out (the switcher, the command menu's
// button) is `title-bar-view.component.test.tsx`'s; ⋯ on a phone: `title-bar-more.test.ts`. Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { chromePage } from "./chrome-page.ts";

/** The elements `selector` names whose box is under 44 px (a touch target) either way: too small. */
const SMALL_TARGETS = (selector: string) => `[...document.querySelectorAll(${JSON.stringify(selector)})]
	.map((element) => [element.textContent || element.getAttribute("aria-label"), element.getBoundingClientRect()])
	.filter(([, box]) => box.width < 44 || box.height < 44)
	.map(([name, box]) => name + ": " + Math.round(box.width) + "x" + Math.round(box.height))`;

describe("the phone's bar", { skip: BROWSER_SKIP }, () => {
	it("shows the account's initial at its end and gives every button a touch target", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				await page.open(`/w/${pi}/${A}/${C}?app=roam-test-app.global`);
				await page.browser.wait(`document.querySelector('[data-title-bar-slot="end"] [data-account]') !== null`);
				await page.browser.wait(`document.querySelector("[data-connection]") === null`);
				const account = "[data-account]";
				const initial = "[data-account] [data-person-initial]";
				assert.equal(
					await page.browser.evaluate(`document.querySelector("${account}").getAttribute("aria-label")`),
					"anna, your settings",
				);
				assert.equal(await page.browser.evaluate(`document.querySelector("${initial}")?.textContent`), "A");
				assert.equal(
					await page.browser.evaluate(`getComputedStyle(document.querySelector("${initial}")).fontSize`),
					"14px",
				);
				const link = await page.browser.box(account);
				const circle = await page.browser.box(initial);
				assert.deepEqual([circle.width, circle.height], [28, 28]);
				assert.equal(circle.x + circle.width / 2, link.x + link.width / 2);
				assert.equal(circle.y + circle.height / 2, link.y + link.height / 2);
				// Mario on his phone, ERNDL-1271: 24 px icons, the account a desktop popup.
				assert.deepEqual(
					await page.browser.evaluate(SMALL_TARGETS("[data-top-bar] :is(button:not([hidden]), [data-account])")),
					[],
				);
				await page.browser.click("[data-account]");
				await page.browser.wait(`document.querySelector("[data-me] [data-me-sign-out]") !== null`);
				assert.deepEqual(
					await page.browser.evaluate(SMALL_TARGETS("[data-me] :is([data-me-section], [data-me-sign-out])")),
					[],
				);
				await page.browser.click("[data-me-close]");
				await page.browser.wait(`document.querySelector("[data-me]") === null`);
			},
			{ viewport: PHONE },
		);
	});
});
