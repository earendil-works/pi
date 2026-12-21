// The main area at a step that only opens or closes a modal route (`entry-scroll.ts`, target §21 "Modal routes") in a
// browser, at both widths: the page under the modal route is the one drawn, so the step is no arrival: opening it
// leaves the main area's position where it is, and Back off it puts nothing back (a position the main area has
// meanwhile stays) and gives the main area no focus (the control focused before it gets it back from the modal route);
// Forward opens it again, the position as it is. The same where the browser tells Back by `popstate` alone (WebKit in a
// cross-origin frame: `test/held-traversals.ts`'s withheld traversal). Two visits of one page are two screens: a jump
// from one onto the other's modal route puts that visit's position back. The views are `test/plugins/tall-view`'s
// (`tall-page.ts`). Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { WITHHOLD_TRAVERSALS } from "../../../test/held-traversals.ts";
import { at, chromePage, meOver } from "./chrome-page.ts";
import { drawn, go, LISTENING, LOOKS, MAIN, PLUGINS, position, scroll, settingsOf, tall } from "./tall-page.ts";

/** The tall view's control after its rows. */
const FIELD = `document.querySelector("[data-tall-field]")`;

describe("the main area at a modal route's step", { skip: BROWSER_SKIP }, () => {
	for (const [width, viewport] of LOOKS)
		it(`neither puts the main area back nor gives it the focus (${width})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A }) => {
					const { browser } = page;
					const under = tall([pi, A]);
					await page.open(under);
					await drawn(browser, A);
					await browser.wait(LISTENING);
					await scroll(browser, 500);
					await browser.evaluate(`${FIELD}.focus({ preventScroll: true })`);
					await go(page, meOver(under));
					await browser.wait(`document.querySelector("[data-me]") !== null`);
					assert.equal(await position(browser), 500, "opening it leaves the main area as it is");
					// Moved while the modal route is open: Back off it puts back no position of its entry.
					await browser.evaluate(`void (${MAIN}.scrollTop = 800)`);
					await browser.back();
					await at(page, under);
					await browser.wait(`document.querySelector("[data-me]") === null`);
					await browser.wait(`document.activeElement === ${FIELD}`);
					assert.equal(await position(browser), 800, "nothing put back");
					assert.equal(await browser.evaluate(`document.activeElement !== ${MAIN}`), true, "no focus taken");
					await browser.forward();
					await at(page, meOver(under));
					await browser.wait(`document.querySelector("[data-me]") !== null`);
					assert.equal(await position(browser), 800, "Forward opens it again, the main area as it is");
				},
				{ viewport, plugins: PLUGINS },
			);
		});

	// Review round 2 (A.5): the step was told by `currententrychange` alone, so a Back WebKit tells by `popstate` alone
	// was an arrival: the main area put back and focused.
	it("neither puts the main area back nor gives it the focus at a Back told by popstate alone", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: WITHHOLD_TRAVERSALS });
				const under = tall([pi, A]);
				await page.open(under);
				await drawn(browser, A);
				await browser.wait(LISTENING);
				await scroll(browser, 500);
				await browser.evaluate(`${FIELD}.focus({ preventScroll: true })`);
				await go(page, meOver(under));
				await browser.wait(`document.querySelector("[data-me]") !== null`);
				await browser.evaluate(`void (${MAIN}.scrollTop = 800)`);
				await browser.back();
				await at(page, under);
				await browser.wait(`document.querySelector("[data-me]") === null`);
				assert.equal(await browser.evaluate("document.documentElement.dataset.withheld"), "traverse", "withheld");
				await browser.wait(`document.activeElement === ${FIELD}`);
				assert.equal(await position(browser), 800, "nothing put back");
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	it("puts back the position of another visit of the page under it: two visits, two screens", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				const under = tall([pi, A]);
				await page.open(under);
				await drawn(browser, A);
				await browser.wait(LISTENING);
				await scroll(browser, 500);
				await go(page, meOver(under));
				await browser.wait(`document.querySelector("[data-me]") !== null`);
				// A link out of the modal route, then the page again: a visit of its own, at a position of its own.
				await go(page, settingsOf([pi, A]));
				await go(page, under);
				await drawn(browser, A);
				await scroll(browser, 200);
				await browser.evaluate("history.go(-2)");
				await at(page, meOver(under));
				await browser.wait(`document.querySelector("[data-me]") !== null`);
				await browser.wait(`${MAIN}.scrollTop === 500`);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});
});
