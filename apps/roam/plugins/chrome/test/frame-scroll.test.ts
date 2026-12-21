// The main area's scrolling (`frame.tsx`, `frame.module.css`, ERNDL-1186) in a browser: the main area scrolls, never
// the document, from the bar's end to the window's, in a browser and in an app, and flows when printed; a whole-page
// view gets the window from the titlebar area's top and no scroller. What a view's content does in it:
// `frame-scroll-content.test.ts`; small windows: `frame-scroll-window.test.ts`. The views are
// `test/plugins/tall-view`'s (`tall-page.ts`). Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, type Browser } from "@earendil-works/pi-roam/v1/testing";
import { setTitlebarArea, titlebarAreas } from "../../../test/titlebar-area.ts";
import { LOOKS, MAIN, tallPage } from "./tall-page.ts";

describe("the frame's scrolling (ERNDL-1186)", { skip: BROWSER_SKIP }, () => {
	for (const [size, viewport] of LOOKS) {
		it(`scrolls the main area from the bar's end, the document never, in a browser and an app (${size})`, async () => {
			await tallPage(viewport, "roam-test-tall-view.tall", async (browser) => {
				for (const area of [undefined, ...titlebarAreas(viewport.width)]) {
					const where = area === undefined ? "a browser" : `area ${JSON.stringify(area)}`;
					await setTitlebarArea(browser, area);
					const bar = await browser.box("[data-top-bar]");
					// The scroller runs from the bar's end to the window's bottom and end edge: its scrollbar never
					// reaches up beside the bar, where an app's window controls are.
					const main = await browser.box("[data-frame] > main");
					const window = await windowSize(browser);
					assert.deepEqual(
						[main.x, main.y, main.x + main.width, main.y + main.height],
						[0, bar.y + bar.height, window.width, window.height],
						`${where}: the main area runs from the bar's end to the window's`,
					);
					if (area !== undefined) assert.ok(main.y >= area.y + area.height, `${where}: below the area`);
					const scrolling = await browser.evaluate<{ document: number; main: boolean }>(
						`({ document: document.scrollingElement.scrollHeight, main: ${MAIN}.scrollHeight > ${MAIN}.clientHeight })`,
					);
					assert.deepEqual(
						scrolling,
						{ document: window.height, main: true },
						`${where}: the main area scrolls, the document never`,
					);
					// Scrolled, the main area moves under the bar; the document and the bar stay.
					await browser.evaluate(`void (${MAIN}.scrollTop = 500)`);
					assert.equal(
						await browser.evaluate(`${MAIN}.scrollTop`),
						500,
						`${where}: scrolled, the main area moves`,
					);
					assert.equal(await browser.evaluate("scrollY"), 0, `${where}: scrolled, the document stays`);
					assert.deepEqual(await browser.box("[data-top-bar]"), bar, `${where}: scrolled, the bar stays`);
					await browser.evaluate(`void (${MAIN}.scrollTop = 0)`);
				}
			});
		});

		it(`gives a whole-page view the window from the titlebar area's top, and no scroller (${size})`, async () => {
			await tallPage(viewport, "roam-test-tall-view.whole", async (browser) => {
				for (const area of [undefined, ...titlebarAreas(viewport.width)]) {
					const where = area === undefined ? "a browser" : `area ${JSON.stringify(area)}`;
					await setTitlebarArea(browser, area);
					const main = await browser.box("[data-frame] > main");
					const window = await windowSize(browser);
					const top = area?.y ?? 0;
					assert.deepEqual(
						[main.x, main.y, main.width, main.height],
						[0, top, window.width, window.height - top],
						`${where}: the whole-page view's area is the window's`,
					);
					// Told to scroll, neither moves: no scrollbar runs under the window controls or the corner button.
					const scrolled = await browser.evaluate<{ document: number; main: number }>(
						`(() => {
							${MAIN}.scrollTop = 500;
							document.scrollingElement.scrollTop = 500;
							return { document: scrollY, main: ${MAIN}.scrollTop };
						})()`,
					);
					assert.deepEqual(
						scrolled,
						{ document: 0, main: 0 },
						`${where}: neither the whole-page view's area nor the document scrolls`,
					);
				}
			});
		});

		// Astra, review round 1: printed, the window's worth of the main area came out, the rest cut.
		it(`flows over the printed pages as the document did (${size})`, async () => {
			await tallPage(viewport, "roam-test-tall-view.tall", async (browser) => {
				await browser.call("Emulation.setEmulatedMedia", { media: "print" });
				const printed = await browser.evaluate<{ frame: number; window: number; hidden: number }>(
					`({
						frame: document.querySelector("[data-frame]").getBoundingClientRect().height,
						window: innerHeight,
						hidden: ${MAIN}.scrollHeight - ${MAIN}.clientHeight,
					})`,
				);
				assert.ok(printed.frame > printed.window, `the printed frame flows: ${JSON.stringify(printed)}`);
				assert.equal(printed.hidden, 0, "the printed main area holds the whole view");
				await browser.call("Emulation.setEmulatedMedia", { media: "" });
			});
		});
	}
});

/** The window's size in CSS pixels. */
function windowSize(browser: Browser): Promise<{ readonly width: number; readonly height: number }> {
	return browser.evaluate("({ width: innerWidth, height: innerHeight })");
}
