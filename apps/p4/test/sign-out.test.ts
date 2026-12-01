// Signing the page out (`src/api/v1/sign-out.ts`, `/v1/web`'s `signOut`) in a browser, through the chrome's account
// menu: the sign-in ends on the server and the page loads signed out; a token another tab kept meanwhile stays. (A refused or unreachable sign-out:
// `plugins/chrome/test/account-menu.test.ts`.) Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE } from "@earendil-works/p4/v1";
import { SignIns } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, openPage } from "@earendil-works/p4/v1/testing";

const TOKEN = `localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`;

/** A page signed in as Anna with the chrome, closed however `fn` ends. */
async function signedIn(fn: (page: OpenedPage) => Promise<void>): Promise<void> {
	const page = await openPage(
		{
			plugins: ["test/plugins/things-fixtures"],
			as: { kind: "person", id: "anna", name: "anna" },
			viewport: DESKTOP,
		},
		context,
	);
	try {
		await page.open("/");
		await page.browser.wait(`document.querySelector("[data-account-menu]") !== null`);
		await fn(page);
	} finally {
		await page.close(context);
	}
}

/** Clicks the account menu's Sign out. */
async function signOut(page: OpenedPage): Promise<void> {
	await page.browser.click("[data-account-menu]");
	await page.browser.click("[data-account-popup] [data-account-sign-out]");
}

describe("signing the page out", { skip: BROWSER_SKIP }, () => {
	it("ends the sign-in on the server and loads the page signed out", async () => {
		await signedIn(async (page) => {
			await signOut(page);
			await page.browser.wait(`document.querySelector(".p4-signed-out") !== null`);
			assert.equal(await page.browser.evaluate(TOKEN), null);
			const left = await page.server.host.root(
				async (ctx) => (await (await ctx.get(SignIns, {})).rows.ofPerson.page({ person: "anna" }, 10, ctx)).items,
				context,
			);
			assert.deepEqual(left, []);
		});
	});

	it("keeps a token another tab kept meanwhile", async () => {
		await signedIn(async (page) => {
			const other = await page.server.host.root(
				async (ctx) =>
					(await ctx.get(SignIns, {})).issue(
						{
							person: { id: "anna", name: "anna" },
							provider: "test",
							subject: "anna",
							label: "tab 2",
							kind: "browser",
						},
						ctx,
					),
				context,
			);
			// Another tab of the origin signed in again: the fetch is on its way when it stores its token.
			await page.browser.evaluate(`(() => {
				const real = window.fetch;
				window.fetch = (input, init) => {
					if (String(input).endsWith("/_p4/sign-out")) localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(other.token)});
					return real(input, init);
				};
			})()`);
			await signOut(page);
			await page.browser.wait(
				`document.querySelector("[data-account-menu]") !== null && ${TOKEN} === ${JSON.stringify(other.token)}`,
			);
		});
	});
});
