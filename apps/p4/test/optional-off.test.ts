// No optional built-in is silently needed: for each built-in plugin but the six the base can't run without (sign-in,
// chrome, things, host-bridge, control, runner), a Pi with that one left out and every other built-in on starts, and
// its owner's page draws the shell (the title bar with the account), home (the home app's launcher; with Home left out
// the first listed app, Coding) and the Plugins page at the address every way in links to (`PLUGINS_PAGE`). A
// dependency an optional plugin doesn't declare shows here as a page that waits for good. One Pi per case: each leaves
// out another plugin. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, openPage, owner } from "@earendil-works/p4/v1/testing";
import { onlyBuiltIns, REQUIRED_BUILT_INS } from "./support.ts";

/** Every built-in folder but those the base can't run without. */
const OPTIONAL = onlyBuiltIns(...REQUIRED_BUILT_INS);

/** The Plugins page's address, which every way in links to (the chrome's `PLUGINS_PAGE`). */
const PLUGINS_PAGE = "/?app=pi.chrome.plugins";

/** A page expression: whether something matches `selector`. */
const present = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

describe("each optional built-in left out", { skip: BROWSER_SKIP }, () => {
	for (const left of OPTIONAL) {
		it(`starts without ${left}, the owner's page drawing the shell, home and the Plugins page`, async () => {
			const page = await openPage({ plugins: [], leaveOut: [left], as: owner, viewport: DESKTOP }, context);
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(present("[data-title-bar] [data-account]"));
				if (left === "home") {
					// The first listed app takes home.
					await browser.wait(`location.search === "?app=pi.coding.app"`);
				} else {
					await browser.wait(present("[data-home-welcome]"));
					assert.equal(await browser.evaluate("location.search"), "?app=pi.home.app");
				}
				await page.open(PLUGINS_PAGE);
				await browser.wait(present("[data-chrome-plugins-list] [data-chrome-plugin]"));
			} finally {
				await page.close(context);
			}
		});
	}
});
