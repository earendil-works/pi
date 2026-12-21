// The main area in small windows (`frame.tsx`, `frame.module.css`, ERNDL-1186) at 200 % text, in a browser and in an
// app: in a window narrower than the page's least width, or with a bar whose controls overflow it, the document stays
// still; in a window so short the main area's padding would not fit, the main area ends at the window's end and the
// view keeps at least half of it. The views are `test/plugins/tall-view`'s (`tall-page.ts`). Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { setTitlebarArea } from "../../../test/titlebar-area.ts";
import { MAIN, tallPage } from "./tall-page.ts";

describe("the main area in small windows (ERNDL-1186)", { skip: BROWSER_SKIP }, () => {
	// Astra, review rounds 25 and 26: the main area's padding, which never shrinks, made it taller than the space below
	// the bar in a short window at 200 % text, and the document scrolled; then, at half that space each, left the view
	// none (Coding's project screen).
	for (const [what, area] of [
		["in a browser", undefined],
		["below an opaque full-screen bar", { x: 0, y: 70, width: 650, height: 0 }],
	] as const) {
		it(`keeps the main area within a window too short for its padding, at 200 % text (${what})`, async () => {
			await tallPage({ width: 650, height: 180, phone: false }, "roam-test-tall-view.tall", async (browser) => {
				await browser.evaluate(`void (document.documentElement.style.fontSize = "200%")`);
				await setTitlebarArea(browser, area);
				const main = await browser.box("[data-frame] > main");
				assert.equal(main.y + main.height, 180, `the main area ends at the window's end: ${what}`);
				const padding = await browser.evaluate<number>(
					`(({ paddingTop, paddingBottom }) => parseFloat(paddingTop) + parseFloat(paddingBottom))(getComputedStyle(${MAIN}))`,
				);
				assert.ok(
					main.height - padding >= main.height / 2 - 0.01,
					`the view keeps at least half the main area: ${what}`,
				);
				const moved = await browser.evaluate<{ x: number; y: number }>(
					"(() => { scrollTo(999, 999); return { x: scrollX, y: scrollY }; })()",
				);
				assert.deepEqual(moved, { x: 0, y: 0 }, `the document never scrolls, however short the window: ${what}`);
			});
		});
	}

	// Astra, review rounds 21 and 24: the base's least width (20rem) let a narrower window (a desktop app at 200 % text
	// size) scroll the document, its scrollbar under the window controls; and so did a bar whose controls overflow it,
	// in a narrow app window at that text size.
	for (const [what, area] of [
		["in a browser", undefined],
		["in an app's titlebar area", { x: 90, y: 0, width: 210, height: 52 }],
	] as const) {
		it(`keeps the document still in a window narrower than the page's least width, at 200 % text (${what})`, async () => {
			await tallPage({ width: 300, height: 480, phone: false }, "roam-test-tall-view.tall", async (browser) => {
				await browser.evaluate(`void (document.documentElement.style.fontSize = "200%")`);
				await setTitlebarArea(browser, area);
				const moved = await browser.evaluate<{ x: number; y: number }>(
					"(() => { scrollTo(999, 999); return { x: scrollX, y: scrollY }; })()",
				);
				assert.deepEqual(moved, { x: 0, y: 0 }, `the document never scrolls, however narrow the window: ${what}`);
			});
		});
	}
});
