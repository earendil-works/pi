// ⋯ in the title bar (`title-bar-more.tsx`) in a browser, with the test app's global app at its piece `bar` (wide
// items, one at the bar's end with a menu entry of its own): ⋯ opens a menu under it at both widths (no sheet, no
// history entry), listing the folded items in the bar's order by their names, a pick pressing the item's own control
// (it stays mounted while folded, its state kept) and closing the menu, an item's own entry running its own pick.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { chromePage } from "./chrome-page.ts";

/** The global app's piece with items in the bar. */
const BAR = "/-/bar?app=p4-test-app.global";

/** A page expression: whether `selector` matches an element that is drawn and visible. */
const shown = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

/** A page expression: whether nothing matches `selector`. */
const none = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) === null`;

/** ⋯'s menu on a desktop, its sheet on a phone, and one folded item's entry in either (`id` none: the item has none). */
const MENU = "[data-title-bar-menu]";
const SHEET = "[data-sheet-frame]";
const ENTRY = "[data-title-bar-menu-item]";

/** A page expression: the entries' labels in ⋯, in order. */
const LABELS = `[...document.querySelectorAll(${JSON.stringify(ENTRY)})].map((e) => e.textContent.trim())`;

/** A page expression: clicks the entry in ⋯ labelled `label`. */
const pick = (label: string) =>
	`[...document.querySelectorAll(${JSON.stringify(ENTRY)})].find((e) => e.textContent.trim() === ${JSON.stringify(label)}).click()`;

describe("⋯ in the title bar", { skip: BROWSER_SKIP }, () => {
	it("lists the folded items in a menu, a pick pressing the item's control or running its own entry (desktop)", async () => {
		await chromePage(
			"anna",
			async (page) => {
				const { browser } = page;
				await page.open(BAR);
				await browser.wait(shown("[data-title-bar-more]"));
				await browser.click("[data-title-bar-more]");
				await browser.wait(shown(MENU));
				const labels = await browser.evaluate<string[]>(LABELS);
				// The folded items, in the bar's order, by their names: an own entry's label, else the control's.
				const folded = await browser.evaluate<string[]>(
					`[...document.querySelectorAll("[data-title-bar] :is([data-bar-item], [data-bar-popup])")].filter((e) => !e.checkVisibility()).map((e) => e.dataset.barItem === "z" ? "Zed" : e.textContent.trim())`,
				);
				assert.deepEqual(labels, folded, "the bar's order, by name");
				assert.deepEqual(labels.slice(-2), ["item f", "Zed"], "the end's item last");
				await browser.settled(MENU);
				await browser.evaluate(pick("item f"));
				await browser.wait(none(MENU));
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-bar-item='f']").hasAttribute("data-bar-pressed")`),
					true,
					"the pick pressed the item",
				);
				await browser.click("[data-title-bar-more]");
				await browser.wait(shown(MENU));
				await browser.settled(MENU);
				await browser.evaluate(pick("Zed"));
				await browser.wait(none(MENU));
				const z = `document.querySelector("[data-bar-item='z']")`;
				assert.equal(await browser.evaluate(`${z}.hasAttribute("data-bar-picked")`), true, "its own pick ran");
				assert.equal(await browser.evaluate(`${z}.hasAttribute("data-bar-pressed")`), false, "not its press");
				assert.deepEqual(browser.errors, []);
			},
			{ viewport: DESKTOP },
		);
	});

	it("lists the folded items in a menu under ⋯, no sheet and no history entry, a pick pressing the item (phone)", async () => {
		await chromePage(
			"anna",
			async (page) => {
				const { browser } = page;
				await page.open(BAR);
				await browser.wait(shown("[data-title-bar-more]"));
				const base = (await browser.history()).index;
				await browser.click("[data-title-bar-more]");
				await browser.wait(shown(`${MENU} ${ENTRY}`));
				assert.equal(await browser.evaluate(none(SHEET)), true, "a menu, no sheet");
				assert.equal((await browser.history()).index, base, "no history entry");
				const more = await browser.box("[data-title-bar-more]");
				const menu = await browser.box(MENU);
				assert.ok(menu.y >= more.y + more.height, "under ⋯");
				await browser.settled(MENU);
				await browser.evaluate(pick("item f"));
				await browser.wait(none(MENU));
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-bar-item='f']").hasAttribute("data-bar-pressed")`),
					true,
					"the pick pressed the item",
				);
				assert.deepEqual(browser.errors, []);
			},
			{ viewport: PHONE },
		);
	});
});
