// The title bar's fold (`title-bar-fold.ts`): how many items show in a room (`shownCount`, no browser; nothing folds
// where ⋯ would only take its place), and in a
// browser with the test app's global app at its piece `bar` (seven items 200 px wide, one deeper, one mounted later
// though declared first): at both widths the items that show are the first in tree order, the rest folded into ⋯,
// which shows only then; the shown items end before the chrome's end items; an item mounted later shows before those
// declared after it, pushing the last shown one into ⋯; the bar measures again as the window narrows and widens, every
// item showing and no ⋯ once all fit; on a phone ⋯ is a touch target. Skipped (the browser cases) without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, type Browser, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { shownCount } from "../title-bar-fold.ts";
import { chromePage, PAINTED } from "./chrome-page.ts";

describe("how many items show in a room", () => {
	it("shows all that fit, with no ⋯", () => {
		assert.equal(shownCount([40, 40, 40], 136, 8, 32), 3);
	});

	it("folds from the end, leaving room for ⋯ after the items that show", () => {
		// 40 + 8 + 40 + 8 + 32 = 128: two show with ⋯; three would take 136.
		assert.equal(shownCount([40, 40, 40], 135, 8, 32), 2);
		assert.equal(shownCount([40, 40, 40], 127, 8, 32), 1, "one shows with ⋯ after it");
		assert.equal(shownCount([40, 40, 40], 10, 8, 32), 0);
	});

	it("folds nothing where what would fold is no wider than ⋯: ⋯ would take its place and free nothing", () => {
		assert.equal(shownCount([32], 30, 8, 32), 1, "one item as wide as ⋯ stays");
		assert.equal(shownCount([24], 20, 8, 32), 1, "one item narrower than ⋯ stays");
		assert.equal(shownCount([40, 40], 70, 8, 32), 0, "an item wider than ⋯ folds, ⋯ alone showing");
	});

	it("counts an empty item no room and no gap", () => {
		assert.equal(shownCount([40, 0, 40], 88, 8, 32), 3);
	});

	it("shows none of no items", () => {
		assert.equal(shownCount([], 0, 8, 32), 0);
	});
});

/** The global app's piece with items in the bar. */
const BAR = "/-/bar?app=roam-test-app.global";

/** The items in tree order, as `BarItems` declares them (`popup`: the one opening a popup of its own). */
const DECLARED = ["a", "b", "c", "d", "e", "popup", "f"];

/** A page expression: whether `selector` matches an element that is drawn and visible. */
const shown = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

/** A page expression: how many items show in the bar's row. */
const SHOWN_IN_ROW = `[...document.querySelectorAll('[data-title-bar-slot="items"] [data-bar-item]')].filter((e) => e.checkVisibility()).length`;

/** What the bar shows: the items in its row in order, those not shown, whether ⋯ shows, and the boxes that must fit. */
type Laid = {
	readonly row: readonly string[];
	readonly hidden: readonly string[];
	readonly more: boolean;
	readonly rowEnd: number;
	readonly endStart: number;
};

/** The page's bar as `Laid` says it. */
function laid(browser: Browser): Promise<Laid> {
	return browser.evaluate<Laid>(`(() => {
		const name = (e) => e.dataset.barItem ?? (e.hasAttribute("data-bar-popup") ? "popup" : "?");
		const all = [...document.querySelectorAll("[data-bar-item], [data-bar-popup]")];
		const visible = (e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true });
		const row = [...document.querySelectorAll('[data-title-bar-slot="items"] :is([data-bar-item], [data-bar-popup])')].filter(visible);
		const more = document.querySelector("[data-title-bar-more]");
		const end = document.querySelector('[data-title-bar-slot="end"]').getBoundingClientRect();
		const last = row.at(-1)?.getBoundingClientRect();
		return {
			row: row.map(name),
			hidden: all.filter((e) => !visible(e)).map(name),
			more: more !== null && visible(more),
			rowEnd: Math.max(last?.right ?? 0, more !== null && visible(more) ? more.getBoundingClientRect().right : 0),
			endStart: end.left,
		};
	})()`);
}

/** Checks `bar` shows the first of `declared` in order and folds the rest, ⋯ only then, all within the bar. */
function assertFolded(bar: Laid, declared: readonly string[], where: string): void {
	assert.deepEqual(bar.row, declared.slice(0, bar.row.length), `${where}: the first items in tree order show`);
	assert.deepEqual(bar.hidden, declared.slice(bar.row.length), `${where}: the rest folded`);
	assert.equal(bar.more, bar.hidden.length > 0, `${where}: ⋯ only with items folded`);
	assert.ok(bar.rowEnd <= bar.endStart + 0.5, `${where}: the items end before the chrome's end items`);
}

describe("the title bar's fold", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`shows the first items in tree order and folds the rest into ⋯, a later one first (${form})`, async () => {
			await chromePage(
				"anna",
				async (page) => {
					const { browser } = page;
					await page.open(BAR);
					await browser.wait(shown("[data-title-bar] [data-bar-item='a']"));
					await browser.wait(shown("[data-title-bar-more]"));
					// The account can arrive after ⋯. Give the fold's ResizeObserver its new share of the row.
					await browser.wait(shown("[data-title-bar] [data-account]"));
					await browser.evaluate(PAINTED);
					const before = await laid(browser);
					assertFolded(before, DECLARED, "at first");
					assert.ok(before.hidden.includes("f"), "the deepest, last declared, folded");
					await browser.click("[data-bar-add]");
					await browser.wait(`document.querySelector("[data-bar-item='late']") !== null`);
					const after = await laid(browser);
					assertFolded(after, ["late", ...DECLARED], "with the later one");
					assert.equal(after.row.length, before.row.length, "as many shown, the last one pushed into ⋯");
					if (viewport.phone) {
						const more = await browser.box("[data-title-bar-more]");
						assert.ok(more.width >= 48 && more.height >= 48, `⋯ a touch target: ${more.width}x${more.height}`);
					}
					assert.deepEqual(browser.errors, []);
				},
				{ viewport },
			);
		});
	}

	it("measures again as the window narrows and widens, every item showing once all fit (desktop)", async () => {
		await chromePage(
			"anna",
			async (page) => {
				const { browser } = page;
				await page.open(BAR);
				await browser.wait(shown("[data-title-bar] [data-bar-item='a']"));
				await browser.wait(shown("[data-title-bar-more]"));
				const wide = (await laid(browser)).row.length;
				await browser.size({ ...DESKTOP, width: 900 });
				await browser.wait(`${SHOWN_IN_ROW} < ${wide}`);
				assertFolded(await laid(browser), DECLARED, "narrowed");
				await browser.size({ ...DESKTOP, width: 2400 });
				await browser.wait(`!(${shown("[data-title-bar-more]")})`);
				const all = await laid(browser);
				assertFolded(all, DECLARED, "widened");
				assert.deepEqual(all.row, DECLARED, "every item shows");
				assert.deepEqual(browser.errors, []);
			},
			{ viewport: DESKTOP },
		);
	});
});
