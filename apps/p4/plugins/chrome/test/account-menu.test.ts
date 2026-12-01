// The account menu (`account-menu.tsx`) in a browser: who is signed in, their own page, and Sign out, which ends the
// page's sign-in and shows the page signed out, no error shown on the way; a sign-out the server can't take shows its
// error beside the menu and the page stays signed in. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE } from "@earendil-works/p4/v1";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { at, chromePage } from "./chrome-page.ts";

/** Records in the session's storage whether an error appeared on the page, across the reload a sign-out makes. */
const WATCH_ERRORS = `new MutationObserver(() => {
	if (document.querySelector("[data-sign-out-error], [data-view-error]") !== null) sessionStorage.setItem("flashed", "1");
}).observe(document.body, { childList: true, subtree: true })`;

/** The page's token, `null` once forgotten. */
const TOKEN = `localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`;

describe("the account menu", { skip: BROWSER_SKIP }, () => {
	it("names the person and opens their own page", async () => {
		await chromePage("anna", async (page) => {
			await page.open("/");
			await page.browser.click("[data-account-menu]");
			await page.browser.wait(
				`document.querySelector("[data-account-popup]")?.textContent.includes("Signed in as anna")`,
			);
			await page.browser.click("[data-account-popup] [data-account-me]");
			await at(page, "/me");
		});
	});

	it("signs out: the page shows itself signed out, no error on the way", async () => {
		await chromePage("anna", async (page) => {
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-account-menu]") !== null`);
			await page.browser.evaluate(WATCH_ERRORS);
			await page.browser.click("[data-account-menu]");
			await page.browser.click("[data-account-popup] [data-account-sign-out]");
			await page.browser.wait(`document.querySelector(".p4-signed-out") !== null`);
			assert.equal(await page.browser.evaluate(TOKEN), null);
			assert.equal(await page.browser.evaluate(`sessionStorage.getItem("flashed")`), null);
		});
	});

	it("shows a refused or unreachable sign-out beside the menu and stays signed in", async () => {
		await chromePage("anna", async (page) => {
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-account-menu]") !== null`);
			// The server answers 500 to the sign-out (the page's own fetch, stood in for that one path).
			await page.browser.evaluate(`(() => {
				const real = window.fetch;
				window.fetch = (input, init) =>
					String(input).endsWith("/_p4/sign-out") ? Promise.resolve(new Response(null, { status: 500 })) : real(input, init);
			})()`);
			await page.browser.click("[data-account-menu]");
			await page.browser.click("[data-account-popup] [data-account-sign-out]");
			await page.browser.wait(`document.querySelector("[data-sign-out-error]") !== null`);
			assert.notEqual(await page.browser.evaluate(TOKEN), null);
			assert.equal(await page.browser.evaluate(`document.querySelector(".p4-signed-out") === null`), true);
			// The server gone: the sign-out can't reach it.
			await page.browser.evaluate(`window.location.reload()`);
			await page.browser.wait(`document.querySelector("[data-account-menu]") !== null`);
			await page.server.stop(context);
			await page.browser.click("[data-account-menu]");
			await page.browser.click("[data-account-popup] [data-account-sign-out]");
			await page.browser.wait(`document.querySelector("[data-sign-out-error]") !== null`);
			assert.notEqual(await page.browser.evaluate(TOKEN), null);
			// The page logs its link's failures while the server is gone.
			page.browser.errors.splice(0);
		});
	});
});
