// What a view's content does in the main area, its scroller (`frame.module.css`, ERNDL-1186), in a browser: a view's
// sticky element sticks at the main area's top inset, what it places absolutely scrolls with it, a control focused
// below scrolls into view in it, not in the document, and the bar stays above whatever a view fixes at the window's
// top. The views are `test/plugins/tall-view`'s (`tall-page.ts`). Skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { LOOKS, MAIN, tallPage } from "./tall-page.ts";

describe("a view's content in the main area (ERNDL-1186)", { skip: BROWSER_SKIP }, () => {
	for (const [size, viewport] of LOOKS) {
		it(`sticks a view's sticky element at the main area's top inset, below the bar (${size})`, async () => {
			await tallPage(viewport, "roam-test-tall-view.tall", async (browser) => {
				await browser.evaluate(`void (${MAIN}.scrollTop = 500)`);
				const head = await browser.box("[data-tall-sticky]");
				const bar = await browser.box("[data-top-bar]");
				const inset = await browser.evaluate<number>(`parseFloat(getComputedStyle(${MAIN}).paddingBlockStart)`);
				assert.equal(head.y, bar.y + bar.height + inset);
			});
		});

		// Opus, review round 2: a view's absolutely placed element has to scroll with the view, as it did in the document.
		it(`scrolls what a view places absolutely with the view (${size})`, async () => {
			await tallPage(viewport, "roam-test-tall-view.tall", async (browser) => {
				await browser.evaluate(`void (document.querySelector("[data-tall-mark]").style.top = "300px")`);
				await browser.evaluate(`void (${MAIN}.scrollTop = 200)`);
				const mark = await browser.box("[data-tall-mark]");
				const main = await browser.box("[data-frame] > main");
				assert.equal(mark.y, main.y + 100, "the main area is the containing block");
			});
		});

		it(`scrolls a control focused past the window's end into view in the main area, not the document (${size})`, async () => {
			await tallPage(viewport, "roam-test-tall-view.tall", async (browser) => {
				await browser.evaluate(`document.querySelector("[data-tall-field]").focus()`);
				const field = await browser.box("[data-tall-field]");
				const main = await browser.box("[data-frame] > main");
				assert.ok(
					field.y >= main.y && field.y + field.height <= main.y + main.height,
					JSON.stringify({ field, main }),
				);
				assert.equal(await browser.evaluate("scrollY"), 0);
			});
		});

		// Astra, review round 1: without the bar above the main area, a view's fixed toolbar took the bar's clicks.
		it(`keeps the bar above a view's fixed element at the window's top (${size})`, async () => {
			await tallPage(viewport, "roam-test-tall-view.tall", async (browser) => {
				await browser.evaluate(`void document.querySelector("[data-tall]").append(Object.assign(
					document.createElement("div"),
					{ style: "position: fixed; inset: 0 0 auto 0; block-size: 120px; z-index: 9999; background: red" },
				))`);
				const menu = await browser.box("[data-top-bar] [data-account]");
				const hit = await browser.evaluate<boolean>(
					`Boolean(document.elementFromPoint(${menu.x + menu.width / 2}, ${menu.y + menu.height / 2})
						?.closest("[data-account]"))`,
				);
				assert.equal(hit, true, "the bar's control takes the click");
			});
		});
	}
});
