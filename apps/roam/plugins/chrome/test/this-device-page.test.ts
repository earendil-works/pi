// Pi on the device the person holds, with the manifest its browser takes (the base's `installable.ts`), over whole loads
// of a tab and then of the app's window (both faked: no test can install an app). In Chrome on Android the prompt the
// settings' button opens is for the app under `/pwa/`; that app's window, sharing the browser's storage, opens signed in
// and offers no such row. An iPhone's tab names the manifest that starts at `/`.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, type OpenedPage, openPage, owner, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { ANDROID } from "../../../test/worker-scope.ts";

const IPHONE =
	"Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Mobile/15E148 Safari/604.1";

/** Before each document's own scripts: an app's window while it is named so, else a tab whose browser offers its prompt. */
const WINDOW = `if (window.name === "app") {
	const real = matchMedia.bind(window);
	window.matchMedia = (query) => /display-mode/.test(query) ? { matches: query === "(display-mode: standalone)" } : real(query);
} else addEventListener("DOMContentLoaded", () => {
	const offer = new Event("beforeinstallprompt", { cancelable: true });
	offer.prompt = async () => { window.prompted = document.querySelector("link[rel=manifest]").href; return { outcome: "accepted" }; };
	dispatchEvent(offer);
});`;

const SECTION = '[data-me-section="pi-this-device"]';

/** A phone's page signed in, in a browser that says it is `userAgent`. */
async function phone(userAgent: string): Promise<OpenedPage> {
	const page = await openPage({ plugins: [], as: owner, viewport: PHONE }, context);
	await page.browser.call("Emulation.setUserAgentOverride", { userAgent });
	await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: WINDOW });
	return page;
}

/** Where the app of manifest `address` starts. */
const startOf = (page: OpenedPage, address: string) =>
	page.browser.evaluate<string>(
		`fetch(${JSON.stringify(address)}).then((answer) => answer.json()).then(({ start_url, scope }) => start_url + " " + scope)`,
	);

it(
	"on Android the button installs the app under /pwa/, which opens signed in and has no such row",
	{ skip: BROWSER_SKIP },
	async () => {
		const page = await phone(ANDROID);
		const { browser } = page;
		try {
			// Not over Home: a new Pi's opens its own sheet, the model providers, over the settings a moment later.
			await page.open("/?app=pi.chrome.plugins&modal=pi.chrome.me");
			// The rows move down once, as the person's name comes in above them: a press meanwhile would miss its row.
			await browser.wait(`document.querySelector("[data-me] [data-person-initial]") !== null`);
			for (const press of [SECTION, "[data-this-device-add]"]) {
				await browser.wait(`document.querySelector(${JSON.stringify(press)}) !== null`);
				// The sheet and each of its pages slide in.
				await browser.settled("[data-me]");
				await browser.click(press);
			}
			await browser.wait(`document.querySelector("[data-this-device-done]") !== null`);
			assert.equal(await startOf(page, await browser.evaluate<string>("window.prompted")), "/pwa/ /pwa/");
			await browser.evaluate(`window.name = "app"`);
			await page.open("/pwa/?modal=pi.chrome.me");
			await browser.wait(`document.querySelector('[data-me-section="sign-ins"]') !== null`);
			assert.equal(await browser.evaluate("location.pathname"), "/pwa/");
			assert.equal(await browser.evaluate(`document.querySelector(${JSON.stringify(SECTION)}) === null`), true);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	},
);

it("an iPhone's app starts at /, also one added without the steps", { skip: BROWSER_SKIP }, async () => {
	const page = await phone(IPHONE);
	try {
		await page.open("/");
		const manifest = await page.browser.evaluate<string>(`document.querySelector("link[rel=manifest]").href`);
		assert.equal(await startOf(page, manifest), "/ /");
	} finally {
		await page.close(context);
	}
});
