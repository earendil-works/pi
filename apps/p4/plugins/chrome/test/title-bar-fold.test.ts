// The title bar's fold (`title-bar-fold.ts`): how many items fold for the rest to fit (`foldCount`, no browser;
// nothing folds where ⋯ would only take its place), and in a browser with the test app's global app at its piece
// `bar` (seven start items 200 px wide, one deeper, one mounted later though declared first, and one end item): at
// both widths the items that show are the first in the bar's order (the start's, then the end's), the rest folded into
// ⋯ one at a time from the trailing end, the end item first; the first start item never folds; ⋯ shows only then, at
// the bar's end right before the account; an item mounted later shows before those declared after it, as the bar's new
// first; the bar measures again as the window narrows and widens, every item showing and no ⋯ once all fit; a phone
// keeps only the first item, ⋯ and the account, ⋯ a touch target. Skipped (the browser cases) without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, type Browser, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { foldCount } from "../title-bar-fold.ts";
import { chromePage } from "./chrome-page.ts";

describe("how many items fold", () => {
	it("folds none that fit, with no ⋯", () => {
		assert.equal(foldCount([40, 40, 40], 144, 8, 32), 0);
	});

	it("folds from the end, one at a time, leaving room for ⋯ after the items that show", () => {
		// 40 + 8 + 40 + 8 + 32 + 8 = 136: two show with ⋯; three would take 144.
		assert.equal(foldCount([40, 40, 40], 143, 8, 32), 1);
		assert.equal(foldCount([40, 40, 40], 135, 8, 32), 2, "one shows with ⋯ after it");
		assert.equal(foldCount([40, 40, 40], 10, 8, 32), 3);
	});

	it("folds nothing where what would fold is no wider than ⋯: ⋯ would take its place and free nothing", () => {
		assert.equal(foldCount([32], 30, 8, 32), 0, "one item as wide as ⋯ stays");
		assert.equal(foldCount([24], 20, 8, 32), 0, "one item narrower than ⋯ stays");
		assert.equal(foldCount([40, 40], 70, 8, 32), 2, "items wider than ⋯ fold, ⋯ alone showing");
	});

	it("counts an empty item no room and no gap", () => {
		assert.equal(foldCount([40, 0, 40], 96, 8, 32), 0);
	});

	it("folds none of no items", () => {
		assert.equal(foldCount([], -10, 8, 32), 0);
	});
});

/** The global app's piece with items in the bar. */
const BAR = "/-/bar?app=p4-test-app.global";

/** The items in the bar's order, as `BarItems` declares them (`popup`: the one opening a popup of its own). */
const DECLARED = ["a", "b", "c", "d", "e", "popup", "f", "z"];

/** A page expression: whether `selector` matches an element that is drawn and visible. */
const shown = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

/** A page expression: how many items show in the bar. */
const SHOWN = `[...document.querySelectorAll('[data-title-bar] :is([data-bar-item], [data-bar-popup])')].filter((e) => e.checkVisibility()).length`;

/** What the bar shows: its items in order, those not shown, whether ⋯ shows, and where ⋯ and the account stand. */
type Laid = {
	readonly row: readonly string[];
	readonly hidden: readonly string[];
	readonly more: boolean;
	/** The right edge of the last item shown; ⋯'s box; the account's left edge; the bar's right edge. */
	readonly itemsEnd: number;
	readonly moreLeft: number;
	readonly moreRight: number;
	readonly account: number;
	readonly barEnd: number;
};

/** The page's bar as `Laid` says it. */
function laid(browser: Browser): Promise<Laid> {
	return browser.evaluate<Laid>(`(() => {
		const name = (e) => e.dataset.barItem ?? (e.hasAttribute("data-bar-popup") ? "popup" : "?");
		const all = [...document.querySelectorAll("[data-title-bar] :is([data-bar-item], [data-bar-popup])")];
		const visible = (e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true });
		const row = all.filter(visible);
		const more = document.querySelector("[data-title-bar-more]");
		const box = more !== null && visible(more) ? more.getBoundingClientRect() : undefined;
		const account = document.querySelector('[data-title-bar-slot="end"] [data-account]').getBoundingClientRect();
		return {
			row: row.map(name),
			hidden: all.filter((e) => !visible(e)).map(name),
			more: box !== undefined,
			itemsEnd: Math.max(...row.map((e) => e.getBoundingClientRect().right)),
			moreLeft: box?.left ?? 0,
			moreRight: box?.right ?? 0,
			account: account.left,
			barEnd: document.querySelector("[data-title-bar]").getBoundingClientRect().right,
		};
	})()`);
}

/** Checks `bar` shows the first of `declared` in order and folds the rest, ⋯ only then before the account. */
function assertFolded(bar: Laid, declared: readonly string[], where: string): void {
	assert.ok(bar.row.length >= 1, `${where}: the first item shows`);
	assert.deepEqual(bar.row, declared.slice(0, bar.row.length), `${where}: the first items in the bar's order show`);
	assert.deepEqual(bar.hidden, declared.slice(bar.row.length), `${where}: the rest folded`);
	assert.equal(bar.more, bar.hidden.length > 0, `${where}: ⋯ only with items folded`);
	if (bar.more) {
		assert.ok(bar.itemsEnd <= bar.moreLeft + 0.5, `${where}: ⋯ after every item shown`);
		assert.ok(bar.moreRight <= bar.account + 0.5, `${where}: ⋯ before the account`);
	}
	assert.ok(bar.itemsEnd <= bar.barEnd + 0.5, `${where}: the items within the bar`);
}

describe("the title bar's fold", { skip: BROWSER_SKIP }, () => {
	it("shows the first items in the bar's order and folds the rest from its end, the primary staying (desktop)", async () => {
		await chromePage(
			"anna",
			async (page) => {
				const { browser } = page;
				await page.open(BAR);
				await browser.wait(shown("[data-title-bar] [data-bar-item='a']"));
				await browser.wait(shown("[data-title-bar-more]"));
				const before = await laid(browser);
				assertFolded(before, DECLARED, "at first");
				assert.ok(before.hidden.includes("z"), "the end's item, last in the bar's order, folded");
				await browser.click("[data-bar-add]");
				await browser.wait(`document.querySelector("[data-bar-item='late']") !== null`);
				await browser.wait(shown("[data-title-bar] [data-bar-item='late']"));
				const after = await laid(browser);
				assertFolded(after, ["late", ...DECLARED], "with the later one");
				assert.ok(after.row.length <= before.row.length, "the later one pushes the last shown into ⋯");
				assert.deepEqual(browser.errors, []);
			},
			{ viewport: DESKTOP },
		);
	});

	it("keeps only the primary, ⋯ and the account where nothing else fits, ⋯ a touch target (phone)", async () => {
		await chromePage(
			"anna",
			async (page) => {
				const { browser } = page;
				await page.open(BAR);
				await browser.wait(shown("[data-title-bar] [data-bar-item='a']"));
				await browser.wait(shown("[data-title-bar-more]"));
				const bar = await laid(browser);
				assertFolded(bar, DECLARED, "on a phone");
				assert.deepEqual(bar.row, ["a"], "the primary alone");
				const more = await browser.box("[data-title-bar-more]");
				assert.ok(more.width >= 48 && more.height >= 48, `⋯ a touch target: ${more.width}x${more.height}`);
				assert.deepEqual(browser.errors, []);
			},
			{ viewport: PHONE },
		);
	});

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
				await browser.wait(`${SHOWN} < ${wide}`);
				assertFolded(await laid(browser), DECLARED, "narrowed");
				await browser.size({ ...DESKTOP, width: 2600 });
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
