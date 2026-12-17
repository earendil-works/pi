// The shipped German plugin is discovered without a fixture, and its texts appear in the real page at a phone's width:
// on a German device the person's own modal route is German (the page's `lang` too: its sign-ins, its theme's row, its
// language's row), German is picked from the language's row (its sheet of choices) and kept over a new document on an
// English device, and home's first run is German. The modal route's German texts at a desktop's width: `web.stand-ins.test.tsx`
// (ERNDL-1768).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, openPage, owner, PHONE } from "@earendil-works/p4/v1/testing";
import { meOver } from "../../../test/page-tools.ts";

/** Whether `selector` matches, as a page script. */
function present(selector: string): string {
	return `document.querySelector(${JSON.stringify(selector)}) !== null`;
}

describe("the German catalogs", { skip: BROWSER_SKIP }, () => {
	it("translate the person's own modal route and home (phone)", async () => {
		const page = await openPage({ plugins: [], as: owner, viewport: PHONE }, context);
		try {
			const { browser } = page;
			await browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: 'Object.defineProperty(Navigator.prototype, "languages", { get: () => ["de-DE"] })',
			});
			await page.open(meOver("/", "sign-ins"));
			await browser.wait(
				'document.querySelector("[data-sign-in-group=\'here\'] h3")?.textContent === "Dieser Browser"',
			);
			await page.open(meOver("/", "preferences"));
			// A row's label names its control (`aria-labelledby`); the control shows the value.
			const label = (name: string) =>
				`document.getElementById(document.querySelector('[data-preference-choice="${name}"]')?.getAttribute("aria-labelledby"))`;
			const value = (name: string) => `document.querySelector('[data-preference-choice="${name}"]')`;
			await browser.wait(`${label("pi.chrome.theme")}?.textContent === "Farbschema"`);
			await browser.wait(
				`document.documentElement.lang === "de" && ${value("pi.chrome.language")}?.textContent === "Browsersprache"`,
			);
			// The production plugin also provides an explicit German choice, independent of device settings.
			await browser.click('[data-preference-choice="pi.chrome.language"]');
			await browser.click('[data-preference-options][data-open] [data-preference-option="de"]');
			await browser.wait(`${value("pi.chrome.language")}?.textContent === "Deutsch"`);
			await browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: 'Object.defineProperty(Navigator.prototype, "languages", { get: () => ["en-US"] })',
			});
			await page.open("/");
			// Past the intro when it plays (a key skips it): the first run's tiles and its restore offer.
			await browser.wait(`${present("[data-home-intro]")} || ${present("[data-home-view='skip']")}`);
			if (await browser.evaluate<boolean>(present("[data-home-intro]")))
				await browser.evaluate(`dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
			await browser.wait(
				`document.querySelector('[data-app-tile="coding"]')?.textContent.includes("Programmieren")`,
			);
			await browser.wait(
				`document.querySelector("[data-restore-offer]")?.textContent.includes("Aus einer Sicherung wiederherstellen")`,
			);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
