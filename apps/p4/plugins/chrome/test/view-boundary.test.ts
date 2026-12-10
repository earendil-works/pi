// The view's boundary (`view-boundary.tsx`) in a browser: a view that throws shows a sentence in its place, the error's
// text folded below, the bar staying, and is reported; another address renders afresh. An app drawing its own bar
// (`bar: "own"`) and placing the account itself whose view throws gets the chrome's bar, the account in it, at both
// widths, until it renders again. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { TestOwnAccountApp } from "../../../test/plugins/test-app/contract.ts";
import { chromePage } from "./chrome-page.ts";

describe("the view's boundary", { skip: BROWSER_SKIP }, () => {
	it("shows a view's error in its place, keeps the bar, and starts afresh at another address", async () => {
		await chromePage("anna", async (page, { pi, A }) => {
			await page.open(`/w/${pi}/${A}?view=p4-test-app.throws`);
			await page.browser.wait(`document.querySelector("[data-view-error]") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-top-bar]") !== null`), true);
			assert.ok((await page.browser.text("[data-view-error]")).includes("This view stopped with an error."));
			await page.browser.click("[data-switcher-pi]");
			await page.browser.wait(`document.querySelector("[data-app='p4-test-app.global']") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-view-error]") === null`), true);
			// The boundary reports it (Opus, ERNDL-1271 round 1, N6), React logs what it caught; nothing else.
			const errors = page.browser.errors.splice(0);
			assert.ok(
				errors.some((error) => error.includes("chrome: the page's view failed")),
				errors.join("\n"),
			);
			assert.ok(
				errors.every((error) => error.includes("the test app's view threw")),
				errors.join("\n"),
			);
		});
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`gives an app with its own bar the chrome's bar while its view fails (${form})`, async () => {
			await chromePage(
				"anna",
				async (page) => {
					const { browser } = page;
					const shown = (selector: string) =>
						browser.wait(
							`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true }) === true`,
						);
					await page.open(`/-/fine?app=${TestOwnAccountApp}`);
					await shown("[data-own-bar] [data-switcher]");
					assert.equal(await browser.evaluate(`document.querySelector("[data-top-bar]") === null`), true);
					// Its view throws: the app's switcher went with it, so the chrome's bar comes, the account in it.
					await browser.evaluate(`navigation.navigate("/-/throws?app=${TestOwnAccountApp}")`);
					await shown("[data-view-error]");
					await shown("[data-top-bar] [data-switcher-pi]");
					await shown("[data-top-bar] [data-account-menu]");
					assert.equal(
						await browser.evaluate(`document.querySelector("[data-titlebar-strip]") === null`),
						true,
						"no strip in the bar's place",
					);
					// It renders again at another address: its own bar, and no chrome bar over it.
					await browser.evaluate(`navigation.navigate("/-/fine?app=${TestOwnAccountApp}")`);
					await shown("[data-own-bar] [data-switcher]");
					await browser.wait(`document.querySelector("[data-top-bar]") === null`);
					const errors = browser.errors.splice(0);
					assert.ok(
						errors.every(
							(error) =>
								error.includes(`${TestOwnAccountApp} threw`) ||
								error.includes("chrome: the page's view failed"),
						),
						errors.join("\n"),
					);
				},
				{ viewport },
			);
		});
	}
});
