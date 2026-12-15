// The shipped German plugin is discovered without a fixture, and its texts appear in the real page at a phone's width:
// on a German device the personal page is German (its `lang` too), German is chosen in the language choice and kept
// over a new document on an English device, and home is German. The personal page's German texts at a desktop's
// width: `web.stand-ins.test.tsx` (ERNDL-1768).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, openPage, owner, PHONE } from "@earendil-works/p4/v1/testing";

describe("the German catalogs", { skip: BROWSER_SKIP }, () => {
	it("translate the personal page and home (phone)", async () => {
		const page = await openPage({ plugins: [], as: owner, viewport: PHONE }, context);
		try {
			const { browser } = page;
			await browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: 'Object.defineProperty(Navigator.prototype, "languages", { get: () => ["de-DE"] })',
			});
			await page.open("/me");
			const language = '[data-preference-choice="pi.chrome.language"]';
			await browser.wait(
				`document.documentElement.lang === "de" && document.querySelector('${language}')?.textContent === "Browsersprache"`,
			);
			await browser.wait('document.querySelector("[data-this-browser]")?.textContent.includes("Dieser Browser")');
			assert.equal(
				await browser.evaluate(
					`document.querySelector('[data-preference-choice="pi.chrome.theme"]').getAttribute("aria-label")`,
				),
				"Farbschema",
			);
			// The production plugin also provides an explicit German choice, independent of device settings.
			await browser.click(language);
			await browser.wait(`document.querySelector('${language}')?.getAttribute("aria-expanded") === "true"`);
			await browser.click('[data-preference-popup="pi.chrome.language"][data-open] [data-preference-option="de"]');
			await browser.wait(`document.querySelector('${language}')?.textContent === "Deutsch"`);
			await browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: 'Object.defineProperty(Navigator.prototype, "languages", { get: () => ["en-US"] })',
			});
			await page.open("/");
			await browser.wait(
				`document.querySelector('[data-app-tile="pi.coding.app"]')?.textContent.includes("Programmieren")`,
			);
			await browser.wait(
				'document.querySelector(\'[data-radius-setup="sign-in"]\')?.textContent.includes("Bei Radius anmelden")',
			);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
