// The main area's position per history entry (`entry-scroll.ts`) in a browser while a page loads: an entry whose page
// loads again on Back keeps its position over the loading (the frame keeping the page it drew meanwhile), also when the
// page leaves it before it drew. The views are
// `test/plugins/tall-view`'s (`tall-page.ts`). Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/p4/v1/testing";
import { gateFrames, recordFrames, releaseFrames } from "../../things/test/page-world.ts";
import { at, chromePage } from "./chrome-page.ts";
import { drawn, go, MAIN, PLUGINS, scroll, tall } from "./tall-page.ts";

describe("the main area's position while a page loads", { skip: BROWSER_SKIP }, () => {
	// Opus and Astra, review round 1: the loading page's clamp to 0 was kept as the entry's position.
	it("keeps an entry's position while its page loads again on Back", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const { browser } = page;
				await recordFrames(page);
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				await scroll(browser, 520);
				await go(page, tall([pi, A, C]));
				await drawn(browser, C);
				// The cap lets go of what A's page held: Back has to load it again.
				await browser.wait(`document.documentElement.dataset.heldFlood === "0"`);
				await browser.evaluate(`void window.dispatchEvent(new Event("held-flood.run"))`);
				await browser.wait(`document.documentElement.dataset.heldFlood === "1"`);
				await gateFrames(page, "");
				await browser.back();
				await at(page, tall([pi, A]));
				// A's page loads again: the frame keeps C's drawn meanwhile, nothing of A's yet.
				assert.equal(await browser.evaluate(`document.querySelector('[data-tall="${A}"]') === null`), true);
				await releaseFrames(page);
				await drawn(browser, A);
				await browser.wait(`${MAIN}.scrollTop === 520`);
			},
			{ viewport: DESKTOP, plugins: [...PLUGINS, "test/plugins/held-flood"] },
		);
	});

	it("keeps the position of an entry the page left while it loaded", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const { browser } = page;
				await recordFrames(page);
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				await scroll(browser, 540);
				await go(page, tall([pi, A, C]));
				await drawn(browser, C);
				await browser.wait(`document.documentElement.dataset.heldFlood === "0"`);
				await browser.evaluate(`void window.dispatchEvent(new Event("held-flood.run"))`);
				await browser.wait(`document.documentElement.dataset.heldFlood === "1"`);
				await gateFrames(page, "");
				await browser.back();
				await at(page, tall([pi, A]));
				// A's page loads again: the frame keeps C's drawn meanwhile, nothing of A's yet.
				assert.equal(await browser.evaluate(`document.querySelector('[data-tall="${A}"]') === null`), true);
				// Forward before A's page drew: A has no position of its own to give.
				await browser.forward();
				await at(page, tall([pi, A, C]));
				await releaseFrames(page);
				await drawn(browser, C);
				await browser.back();
				await drawn(browser, A);
				await browser.wait(`${MAIN}.scrollTop === 540`);
			},
			{ viewport: DESKTOP, plugins: [...PLUGINS, "test/plugins/held-flood"] },
		);
	});
});
