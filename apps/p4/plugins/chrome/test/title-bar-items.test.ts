// The title bar's items (`title-bar-items.tsx`, `title-bar.tsx`) in a browser, with the test app's `p4-test-app.own`
// placing the chrome's items itself (`frame: "own"`): its first item seen at the bar's start, the title a heading with
// its subtitle, its other items after it, none of the chrome's own items, on a phone; a long title and subtitle
// truncated, the items keeping their room, at both widths. The items' rules (tree order, a content change staying in
// its item, a screen's items going with it, the latest title alone, none of a hosted view) are
// `title-bar-items.stand-ins.test.tsx`'s (ERNDL-1768); the fold, `title-bar-fold.test.ts`. Where the bar sits in an
// app's window: `frame.test.ts`. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { TestOwnApp } from "../../../test/plugins/test-app/contract.ts";
import { chromePage } from "./chrome-page.ts";

/** A page expression: whether `selector` matches an element that is drawn and visible. */
const shown = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

/** A page expression: the title bar's slot an element matching `selector` lies in, if any. */
const slotOf = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.closest("[data-title-bar-slot]")?.dataset.titleBarSlot ?? null`;

describe("the title bar's items", { skip: BROWSER_SKIP }, () => {
	// One run, the phone's, the items seen in their places: the rules are `title-bar-items.stand-ins.test.tsx`'s
	// (ERNDL-1768).
	for (const viewport of [PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`shows an app's first item at the bar's start, its title, its other items after it, none of the chrome's own (${form})`, async () => {
			await chromePage(
				"anna",
				async (page) => {
					const { browser } = page;
					await page.open(`/?app=${TestOwnApp}`);
					await browser.wait(shown("[data-title-bar] [data-own-bar] [data-switcher]"));
					// The account draws once the person's hold answers, which may come after the switcher's.
					await browser.wait(shown("[data-title-bar] [data-own-account] [data-account-menu]"));
					assert.equal(await browser.evaluate(slotOf("[data-own-bar]")), "start", "the first item at the start");
					assert.equal(await browser.evaluate(slotOf("[data-own-title]")), "title", "the title in its place");
					assert.equal(await browser.evaluate(slotOf("[data-own-account]")), "items", "the others after it");
					assert.equal(await browser.evaluate(shown("[data-title-bar] h1 [data-own-title]")), true);
					assert.equal(await browser.evaluate(shown("[data-title-bar] [data-own-subtitle]")), true);
					assert.equal(
						await browser.evaluate(`document.querySelectorAll("[data-title-bar] [data-switcher-pi]").length`),
						1,
						"the app's switcher, none of the chrome's",
					);
					assert.equal(
						await browser.evaluate(`document.querySelectorAll("[data-title-bar] [data-account-menu]").length`),
						1,
						"the app's account, none of the chrome's",
					);
					assert.deepEqual(browser.errors, []);
				},
				{ viewport },
			);
		});
	}

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`truncates a long title and subtitle, the items keeping their room (${form})`, async () => {
			await chromePage(
				"anna",
				async (page) => {
					const { browser } = page;
					await page.open(`/-/long?app=${TestOwnApp}`);
					await browser.wait(shown("[data-title-bar] [data-own-bar] [data-switcher]"));
					await browser.wait(shown("[data-title-bar] [data-account-menu]"));
					const fits = (selector: string) =>
						`[...document.querySelectorAll(${JSON.stringify(selector)})].every((e) => e.scrollWidth <= e.clientWidth)`;
					assert.equal(await browser.evaluate(fits('[data-title-bar-slot="start"]')), true, "the start whole");
					assert.equal(await browser.evaluate(fits('[data-title-bar-slot="items"]')), true, "the items whole");
					const lead = await browser.box('[data-title-bar-slot="start"]');
					const title = await browser.box('[data-title-bar-slot="title"]');
					const items = await browser.box('[data-title-bar-slot="items"]');
					assert.ok(title.x >= lead.x + lead.width, "the title after the start");
					assert.ok(items.x >= title.x + title.width, "the items after the title");
					assert.ok(items.x + items.width <= viewport.width, "the items in the window");
					// Each clipped inside its own box, which ends within the title's.
					for (const part of ["[data-own-title]", "[data-own-subtitle]"]) {
						const clip = `document.querySelector(${JSON.stringify(part)}).parentElement`;
						const box = await browser.evaluate<{ end: number; cut: boolean }>(
							`(() => { const e = ${clip}; const r = e.getBoundingClientRect(); return { end: r.right, cut: e.scrollWidth > e.clientWidth }; })()`,
						);
						assert.ok(box.cut, `${part} truncated`);
						assert.ok(box.end <= title.x + title.width + 1, `${part} within the title`);
					}
					assert.deepEqual(browser.errors, []);
				},
				{ viewport },
			);
		});
	}
});
