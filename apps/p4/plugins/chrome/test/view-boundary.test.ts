// The view's boundary (`view-boundary.tsx`) in a browser: an app placing the chrome's parts in the title bar itself
// (`frame: "own"`) whose view throws gets the chrome's own items, the account among them, seen on a phone, until it
// renders again (a view's error in its place, reported, and the desktop's run: `view-boundary.stand-ins.test.tsx`, ERNDL-1768). Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, PHONE } from "@earendil-works/p4/v1/testing";
import { TestOwnApp } from "../../../test/plugins/test-app/contract.ts";
import { chromePage } from "./chrome-page.ts";

describe("the view's boundary", { skip: BROWSER_SKIP }, () => {
	// One run, the phone's, the chrome's items seen: the rules are `view-boundary.stand-ins.test.tsx`'s (ERNDL-1768).
	for (const viewport of [PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`gives an app placing the chrome's items the chrome's own items while its view fails (${form})`, async () => {
			await chromePage(
				"anna",
				async (page) => {
					const { browser } = page;
					const shown = (selector: string) =>
						browser.wait(
							`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true }) === true`,
						);
					const homes = `document.querySelectorAll("[data-title-bar] [data-switcher-pi]").length`;
					await page.open(`/-/fine?app=${TestOwnApp}`);
					await shown("[data-title-bar] [data-own-bar] [data-switcher]");
					assert.equal(await browser.evaluate(homes), 1, "the app's switcher only, none of the chrome's");
					// Its view throws: the app's items went with it, so the chrome's own come, the account among them.
					await browser.evaluate(`document.querySelector("[data-title-bar]").dataset.kept = ""`);
					await browser.evaluate(
						`history.pushState({ p4entry: crypto.randomUUID() }, "", "/-/throws?app=${TestOwnApp}")`,
					);
					await shown("[data-view-error]");
					await shown("[data-title-bar] [data-switcher-pi]");
					await shown("[data-title-bar] [data-account-menu]");
					assert.equal(await browser.evaluate(`document.querySelector("[data-own-bar]") === null`), true);
					// It renders again at another address: its own items, and none of the chrome's.
					await browser.evaluate(
						`history.pushState({ p4entry: crypto.randomUUID() }, "", "/-/fine?app=${TestOwnApp}")`,
					);
					await shown("[data-title-bar] [data-own-bar] [data-switcher]");
					await browser.wait(`${homes} === 1`);
					assert.equal(
						await browser.evaluate(`document.querySelector("[data-title-bar]").dataset.kept`),
						"",
						"the same bar, the same document",
					);
					const errors = browser.errors.splice(0);
					assert.ok(
						errors.every(
							(error) =>
								error.includes(`${TestOwnApp} threw`) || error.includes("chrome: the page's view failed"),
						),
						errors.join("\n"),
					);
				},
				{ viewport },
			);
		});
	}
});
