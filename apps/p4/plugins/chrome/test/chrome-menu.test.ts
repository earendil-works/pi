// `ChromeMenu` (`chrome-menu.tsx`) and `Account` (`account-menu.tsx`) in a browser, placed in the window's title bar by
// an app placing the chrome's items itself (`frame: "own"`, the test app's `p4-test-app.own`): the chrome adds none of
// its own items to the bar at either width, its menu no account; the account the app placed is in the viewport's form,
// on a desktop the account menu with the person's name (no sheet), on a phone the button opening the account sheet.
// One scheme, the light one (the account's form at each width on page stand-ins: `chrome-menu.stand-ins.test.tsx`, ERNDL-1768).
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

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

/** The app placing the chrome's items itself, named by the address at home. */
const OWN_BAR = "/?app=p4-test-app.own";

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
		await page.browser.wait(shown("[data-title-bar] [data-own-bar] [data-switcher]"));
		await page.browser.wait(shown("[data-title-bar] [data-own-trailing] [data-account-menu]"));
		assert.equal(
			await page.browser.evaluate(`document.querySelectorAll("[data-title-bar] [data-account-menu]").length`),
			1,
			"the app's account only: none of the chrome's, none in the menu",
		);
		await fn(page);
		assert.deepEqual(page.browser.errors, []);
		assert.deepEqual(page.server.errors, []);
	} finally {
		await page.close(context);
	}
}

describe("the chrome's menu and account placed by an app in the title bar", { skip: BROWSER_SKIP }, () => {
	// One run each, the light scheme's, the entries seen: the rest is `chrome-menu.stand-ins.test.tsx`'s (ERNDL-1768).
	for (const colorScheme of ["light"] as const) {
		it(`gives the account as the desktop's menu on a desktop (${colorScheme})`, async () => {
			await ownBarPage(DESKTOP, colorScheme, async ({ browser }) => {
				await browser.click("[data-own-trailing] [data-account-menu]");
				await browser.wait(shown("[data-account-popup] [data-account-me]"));
				assert.equal(await browser.evaluate(none("[data-account-sheet]")), true, "no account sheet");
			});
		});

		it(`gives the account as the phone's button and sheet on a phone (${colorScheme})`, async () => {
			await ownBarPage(PHONE, colorScheme, async ({ browser }) => {
				await browser.click("[data-own-trailing] [data-account-menu]");
				await browser.wait(shown("[data-account-sheet] [data-account-me]"));
			});
		});
	}
});
