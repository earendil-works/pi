// `ChromeMenu` (`chrome-menu.tsx`) in a browser, in an app drawing its own bar (`bar: "own"`) that leaves the account
// to it (the test app's `p4-test-app.own-bar`): the chrome draws no bar over the app at either width; the account is
// in the viewport's form, on a desktop the account menu with the person's name (no phone icon, no sheet), on a phone
// the icon opening the account sheet. Light and dark. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import {
	BROWSER_SKIP,
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	type Viewport,
} from "@earendil-works/p4/v1/testing";

/** The app with its own bar, named by the address at home. */
const OWN_BAR = "/?app=p4-test-app.own-bar";

/** A page expression: whether `selector` matches an element that is drawn and visible. */
const shown = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

/** A page expression: whether nothing matches `selector`. */
const none = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) === null`;

/** Opens the test app's own-bar app as the owner at `viewport` in `colorScheme`, runs `fn`, checks nothing failed. */
async function ownBarPage(
	viewport: Viewport,
	colorScheme: "light" | "dark",
	fn: (page: OpenedPage) => Promise<void>,
): Promise<void> {
	const page = await openPage({ plugins: ["test/plugins/test-app"], as: owner, viewport, colorScheme }, context);
	try {
		await page.open(OWN_BAR);
		await page.browser.wait(shown("[data-own-bar] [data-switcher]"));
		assert.equal(await page.browser.evaluate(none("[data-top-bar]")), true, "no chrome bar over the app");
		await fn(page);
		assert.deepEqual(page.browser.errors, []);
		assert.deepEqual(page.server.errors, []);
	} finally {
		await page.close(context);
	}
}

describe("the chrome's menu in an app's own bar", { skip: BROWSER_SKIP }, () => {
	for (const colorScheme of ["light", "dark"] as const) {
		it(`gives the account as the desktop's menu on a desktop (${colorScheme})`, async () => {
			await ownBarPage(DESKTOP, colorScheme, async ({ browser }) => {
				await browser.wait(shown("[data-own-bar] [data-account-menu]"));
				assert.equal(await browser.evaluate(none("[data-chrome-menu='icon']")), true, "no phone account icon");
				await browser.click("[data-own-bar] [data-account-menu]");
				await browser.wait(shown("[data-account-popup] [data-account-me]"));
				assert.equal(await browser.evaluate(none("[data-account-sheet]")), true, "no account sheet");
			});
		});

		it(`gives the account as the phone's icon and sheet on a phone (${colorScheme})`, async () => {
			await ownBarPage(PHONE, colorScheme, async ({ browser }) => {
				await browser.wait(shown("[data-own-bar] [data-chrome-menu='icon']"));
				await browser.click("[data-own-bar] [data-chrome-menu='icon']");
				await browser.wait(shown("[data-account-sheet] [data-account-me]"));
			});
		});
	}
});
