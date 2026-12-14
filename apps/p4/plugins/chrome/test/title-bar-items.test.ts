// The title bar's items (`title-bar-items.tsx`, `title-bar.tsx`) in a browser, with the test app's `p4-test-app.own`
// placing the chrome's items itself (`frame: "own"`): each item in its slot, the title a heading with its subtitle,
// none of the chrome's own items, at both widths; an item's changing content keeps its place among the slot's items; a
// screen's items go with it and the chrome's own come back; the latest title mounted shows alone, the one before once
// it goes; an item or a title in a hosted view is in no bar, the same view as the page's top view fills it. Where the
// bar sits in an app's window: `frame.test.ts`. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { TestOwnApp } from "../../../test/plugins/test-app/contract.ts";
import { chromePage } from "./chrome-page.ts";

/** A page expression: whether `selector` matches an element that is drawn and visible. */
const shown = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

/** A page expression: whether nothing matches `selector`. */
const none = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) === null`;

/** A page expression: the title bar's slot an element matching `selector` lies in, if any. */
const slotOf = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.closest("[data-title-bar-slot]")?.dataset.titleBarSlot ?? null`;

describe("the title bar's items", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`shows each item in its slot and the latest title, none of the chrome's own for an app placing them (${form})`, async () => {
			await chromePage(
				"anna",
				async (page) => {
					const { browser } = page;
					await page.open(`/?app=${TestOwnApp}`);
					await browser.wait(shown("[data-title-bar] [data-own-bar] [data-switcher]"));
					// The account draws once the person's hold answers, which may come after the switcher's.
					await browser.wait(shown("[data-title-bar] [data-own-trailing] [data-account-menu]"));
					assert.equal(await browser.evaluate(slotOf("[data-own-bar]")), "leading", "the item in its slot");
					assert.equal(await browser.evaluate(slotOf("[data-own-trailing]")), "trailing", "the item in its slot");
					assert.equal(await browser.evaluate(slotOf("[data-own-title]")), "title", "the title in its slot");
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

		it(`truncates a long title and subtitle, the slots' items keeping their room (${form})`, async () => {
			await chromePage(
				"anna",
				async (page) => {
					const { browser } = page;
					await page.open(`/-/long?app=${TestOwnApp}`);
					await browser.wait(shown("[data-title-bar] [data-own-bar] [data-switcher]"));
					await browser.wait(shown("[data-title-bar] [data-account-menu]"));
					const fits = (selector: string) =>
						`[...document.querySelectorAll(${JSON.stringify(selector)})].every((e) => e.scrollWidth <= e.clientWidth)`;
					assert.equal(await browser.evaluate(fits('[data-title-bar-slot="leading"]')), true, "leading whole");
					assert.equal(await browser.evaluate(fits('[data-title-bar-slot="trailing"]')), true, "trailing whole");
					const lead = await browser.box('[data-title-bar-slot="leading"]');
					const title = await browser.box('[data-title-bar-slot="title"]');
					const trail = await browser.box('[data-title-bar-slot="trailing"]');
					assert.ok(title.x >= lead.x + lead.width, "the title after the leading items");
					assert.ok(trail.x >= title.x + title.width, "the trailing items after the title");
					assert.ok(trail.x + trail.width <= viewport.width, "the trailing items in the window");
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

	it(`keeps an item's content in its place among the slot's items when the content changes`, async () => {
		await chromePage(
			"anna",
			async (page) => {
				const { browser } = page;
				await page.open(`/-/fine?app=${TestOwnApp}`);
				await browser.wait(shown("[data-title-bar] [data-own-lead2]"));
				await browser.evaluate(
					`history.pushState({ p4entry: crypto.randomUUID() }, "", "/-/extra?app=${TestOwnApp}")`,
				);
				await browser.wait(shown("[data-title-bar] [data-own-extra]"));
				assert.equal(
					await browser.evaluate(
						`!!(document.querySelector("[data-own-extra]").compareDocumentPosition(document.querySelector("[data-own-lead2]")) & Node.DOCUMENT_POSITION_FOLLOWING)`,
					),
					true,
					"the first item's new content before the second item",
				);
				assert.deepEqual(browser.errors, []);
			},
			{ viewport: DESKTOP },
		);
	});

	it(`takes a screen's items and title with it, and the chrome's own come back`, async () => {
		await chromePage(
			"anna",
			async (page) => {
				const { browser } = page;
				await page.open(`/?app=${TestOwnApp}`);
				await browser.wait(shown("[data-title-bar] [data-own-title]"));
				await browser.evaluate(`history.pushState({ p4entry: crypto.randomUUID() }, "", "/")`);
				await browser.wait(`document.querySelector("[data-app='p4-test-app.global']") !== null`);
				await browser.wait(none("[data-own-title]"));
				assert.equal(await browser.evaluate(none("[data-own-bar], [data-own-trailing]")), true);
				assert.equal(await browser.evaluate(none("[data-title-bar-title]")), true, "no title left");
				await browser.wait(shown("[data-title-bar] [data-switcher-pi]"));
				assert.equal(await browser.evaluate(slotOf("[data-switcher-pi]")), "leading");
				assert.equal(await browser.evaluate(slotOf("[data-account-menu]")), "trailing");
				assert.deepEqual(browser.errors, []);
			},
			{ viewport: DESKTOP },
		);
	});

	it(`shows the latest title mounted, alone, and the one before once it goes`, async () => {
		await chromePage(
			"anna",
			async (page) => {
				const { browser } = page;
				await page.open(`/-/second?app=${TestOwnApp}`);
				await browser.wait(shown("[data-title-bar] [data-own-second]"));
				assert.equal(await browser.evaluate(none("[data-own-title]")), true, "the latest title alone");
				// In the same document: the bar stays, the second title goes.
				await browser.evaluate(`document.querySelector("[data-title-bar]").dataset.kept = ""`);
				await browser.evaluate(
					`history.pushState({ p4entry: crypto.randomUUID() }, "", "/-/fine?app=${TestOwnApp}")`,
				);
				await browser.wait(shown("[data-title-bar] [data-own-title]"));
				assert.equal(await browser.evaluate(none("[data-own-second]")), true);
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-title-bar]").dataset.kept`),
					"",
					"the same bar, the same document",
				);
				assert.deepEqual(browser.errors, []);
			},
			{ viewport: DESKTOP },
		);
	});

	it(`shows no item or title of a hosted view, those of the same view as the page's top view`, async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				// The own app hosts the items view for a workspace's focus.
				await page.open(`/w/${pi}/${A}?app=${TestOwnApp}`);
				await browser.wait(`document.querySelector("[data-items='${A}']") !== null`);
				await browser.wait(shown("[data-title-bar] [data-own-title]"));
				assert.equal(
					await browser.evaluate(none("[data-items-trailing], [data-items-title]")),
					true,
					"no item or title of a hosted view in the bar",
				);
				// The same view as the page's top view fills the bar.
				await page.open(`/w/${pi}/${A}?view=p4-test-app.items`);
				await browser.wait(shown(`[data-title-bar] [data-items-title='${A}']`));
				assert.equal(await browser.evaluate(slotOf("[data-items-trailing]")), "trailing");
				assert.deepEqual(browser.errors, []);
			},
			{ viewport: DESKTOP },
		);
	});
});
