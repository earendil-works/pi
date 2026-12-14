// The title of a page no app draws (`target-title.tsx`) in a browser, at the desktop's and the phone's width: the
// page's name shown in the window's title bar, no row under it; ⚙ at the bar's end pushes its Settings face, which the
// bar names by the Settings path (on a desktop the places above as links to their Settings, beside a phone's switcher
// the kind's icon and the name alone, whole; the name current), with no way up of the face's own; × goes back to the
// view, leaving no entry naming the face. On a phone ⚙ and × are touch targets (48 px). Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, ids, type OpenedPage, PHONE } from "@earendil-works/p4/v1/testing";
import { CardKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import { at, chromePage, pathTo, personOf } from "./chrome-page.ts";

/** A page expression: whether `selector` finds an element that is rendered, visible and opaque. */
const shown = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

/** The rounded size of the element `selector` finds. */
function size(page: OpenedPage, selector: string): Promise<{ readonly width: number; readonly height: number }> {
	return page.browser.evaluate(`(() => {
		const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
		return { width: Math.round(box.width), height: Math.round(box.height) };
	})()`);
}

describe("the title of a page no app draws", { skip: BROWSER_SKIP }, () => {
	for (const [width, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`names the page in the bar, ⚙ to its Settings path, × back to its view (${width})`, async () => {
			await chromePage(
				"anna",
				async (page, tree, writes) => {
					const place = ids.workspace(await writes.workspace("Place", tree.pi));
					await writes.role(personOf(tree, "anna"), "editor", { workspace: place });
					const card = await writes.thing("Red", { kind: CardKind.name, workspace: place });
					await page.open(pathTo([tree.pi, place], `/t/${card}`));
					await page.browser.wait(shown("[data-title-bar] [data-target-title]"));
					assert.equal(await page.browser.text("[data-title-bar] [data-target-title]"), "Red");
					await page.browser.wait(shown("[data-title-bar] [data-target-settings]"));
					if (width === "phone")
						assert.deepEqual(
							await size(page, "[data-target-settings]"),
							{ width: 48, height: 48 },
							"⚙ a touch target",
						);
					const before = (await page.browser.history()).index;
					await page.browser.click("[data-target-settings]");
					await at(page, pathTo([tree.pi, place], `/t/${card}/settings`));
					await page.browser.wait(shown("[data-title-bar] [data-things-settings-path] [aria-current]"));
					assert.equal(await page.browser.text("[data-things-settings-path] [aria-current]"), "Red");
					// A short name shows whole, also beside the phone's switcher: it ends inside the bar's title.
					await page.browser.wait(`(() => {
						const name = document.querySelector("[data-things-settings-path] [aria-current]").getBoundingClientRect();
						const title = document.querySelector("[data-title-bar-title]").getBoundingClientRect();
						return name.width > 0 && name.right <= title.right;
					})()`);
					// The place above: its crumb on a desktop; a phone's bar beside the switcher has room for the name alone,
					// no word or chevron before it.
					if (width === "desktop") await page.browser.wait(shown(`[data-things-ancestor="${place}"]`));
					else
						await page.browser.wait(
							`[...document.querySelector("[data-things-settings-path]").children].filter((e) => e.checkVisibility()).length === 2`,
						);
					await page.browser.wait(shown("[data-things-thing-settings]:not([data-drawing])"));
					assert.equal(
						await page.browser.evaluate(`document.querySelector("[data-things-settings-up]") === null`),
						true,
						"the path is the way up",
					);
					assert.equal((await page.browser.history()).index, before + 1, "⚙ pushes the Settings face");
					await page.browser.wait(shown("[data-title-bar] [data-target-settings-close]"));
					if (width === "phone")
						assert.deepEqual(
							await size(page, "[data-target-settings-close]"),
							{ width: 48, height: 48 },
							"× a touch target",
						);
					await page.browser.click("[data-target-settings-close]");
					// The card's default view, its `?view=` written in place.
					await page.browser.wait(
						`location.pathname === ${JSON.stringify(pathTo([tree.pi, place], `/t/${card}`))}`,
					);
					await page.browser.wait(shown("[data-title-bar] [data-target-settings]"));
					assert.equal(await page.browser.text("[data-title-bar] [data-target-title]"), "Red");
					// × replaces the face's entry with the view's, which the page host meets at the entry before it.
					const after = await page.browser.history();
					assert.equal(after.index, before, "back at the view's entry");
					assert.deepEqual(
						after.urls.filter((url) => url.includes("/settings")),
						[],
						"no entry names the Settings face",
					);
				},
				{ viewport, plugins: ["test/plugins/chrome-kinds"] },
			);
		});
	}
});
