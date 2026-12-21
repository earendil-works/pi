// ⋯ in the title bar (`title-bar-more.tsx`) in a browser, with the test app's global app at its piece `bar` (wide
// items, one opening a popup of its own): on a desktop ⋯ opens a popover with the folded items' own content, a press
// of one working there and closing ⋯, a press of the one opening a popup of its own leaving ⋯ open, an item's state
// kept between its presses (it is moved, not mounted again); on a phone ⋯ opens a sheet, one history entry Back closes,
// a press there closing it with no entry left, and the window widening past the phone's width closes it, its entry
// gone. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { chromePage } from "./chrome-page.ts";

/** The global app's piece with items in the bar. */
const BAR = "/-/bar?app=roam-test-app.global";

/** A page expression: whether `selector` matches an element that is drawn and visible. */
const shown = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

/** A page expression: whether nothing matches `selector`. */
const none = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) === null`;

/** ⋯'s panel. */
const PANEL = "[data-title-bar-panel]";

describe("⋯ in the title bar", { skip: BROWSER_SKIP }, () => {
	it("opens the folded items in a popover, a press working there and closing it, a popup's own leaving it open (desktop)", async () => {
		await chromePage(
			"anna",
			async (page) => {
				const { browser } = page;
				await page.open(BAR);
				await browser.wait(shown("[data-title-bar-more]"));
				await browser.click("[data-title-bar-more]");
				await browser.wait(shown(`${PANEL} [data-bar-item='f']`));
				await browser.settled(PANEL);
				await browser.click(`${PANEL} [data-bar-popup]`);
				// A press's close, and the popover's closing animation after it, would have ended by then.
				await browser.evaluate("new Promise((done) => setTimeout(done, 500))");
				assert.equal(await browser.evaluate(shown(PANEL)), true, "a popup of its own leaves ⋯ open");
				await browser.click(`${PANEL} [data-bar-item='f']`);
				await browser.wait(none(PANEL));
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-bar-item='f']").hasAttribute("data-bar-pressed")`),
					true,
					"the press worked",
				);
				await browser.click("[data-title-bar-more]");
				await browser.wait(shown(`${PANEL} [data-bar-item='f'][data-bar-pressed]`));
				assert.deepEqual(browser.errors, []);
			},
			{ viewport: DESKTOP },
		);
	});

	it("opens the folded items in a sheet, one entry Back closes, a press closing it with no entry left (phone)", async () => {
		await chromePage(
			"anna",
			async (page) => {
				const { browser } = page;
				await page.open(BAR);
				await browser.wait(shown("[data-title-bar-more]"));
				const base = (await browser.history()).index;
				await browser.click("[data-title-bar-more]");
				// The deepest item, folded first: in ⋯ whatever fits beside the end items (the first may not fold).
				await browser.wait(shown(`[data-sheet-frame] ${PANEL} [data-bar-item='f']`));
				assert.equal((await browser.history()).index, base + 1, "the sheet one entry");
				await browser.back();
				await browser.wait(`${none("[data-sheet-frame]")} && history.state?.roamSheet === undefined`);
				assert.equal((await browser.history()).index, base);
				await browser.click("[data-title-bar-more]");
				await browser.wait(shown(`${PANEL} [data-bar-item='f']`));
				await browser.settled("[data-sheet-frame]");
				await browser.click(`${PANEL} [data-bar-item='f']`);
				await browser.wait(`${none("[data-sheet-frame]")} && history.state?.roamSheet === undefined`);
				assert.equal((await browser.history()).index, base, "no entry left");
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-bar-item='f']").hasAttribute("data-bar-pressed")`),
					true,
					"the press worked",
				);
				assert.deepEqual(browser.errors, []);
			},
			{ viewport: PHONE },
		);
	});

	it("closes the sheet when the window widens, its entry gone (phone, then desktop)", async () => {
		await chromePage(
			"anna",
			async (page) => {
				const { browser } = page;
				await page.open(BAR);
				await browser.wait(shown("[data-title-bar-more]"));
				const base = (await browser.history()).index;
				await browser.click("[data-title-bar-more]");
				await browser.wait(shown(`[data-sheet-frame] ${PANEL}`));
				await browser.size(DESKTOP);
				await browser.wait(`${none("[data-sheet-frame]")} && history.state?.roamSheet === undefined`);
				assert.equal((await browser.history()).index, base, "no entry left");
				await browser.wait(shown("[data-title-bar] [data-bar-item='a']"));
				assert.deepEqual(browser.errors, []);
			},
			{ viewport: PHONE },
		);
	});
});
