// Signing the page out (`src/api/v1/sign-out.ts`, `/v1/web`'s `signOut`) in a browser, through Sign out in the person's
// own modal route (the account opens it): the sign-in ends on the server and the page loads signed out; a token another
// tab kept meanwhile stays; the sign-in ended is the one the page started with, also when another tab replaced or
// forgot the stored token before the click. (A refused or unreachable sign-out: `plugins/chrome/test/account.test.ts`.)
// Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
// roam-test: service worker (the page reloaded after sign-out)

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE, type SignInId } from "@earendil-works/pi-roam/v1";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { BROWSER_SKIP, DESKTOP, ids, type OpenedPage, openPage } from "@earendil-works/pi-roam/v1/testing";

const TOKEN = `localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`;

/** A page signed in as Anna with the chrome, closed however `fn` ends. */
async function signedIn(fn: (page: OpenedPage) => Promise<void>): Promise<void> {
	const page = await openPage(
		{
			plugins: [],
			as: { kind: "person", person: ids.person("anna"), name: "anna" },
			viewport: DESKTOP,
		},
		context,
	);
	try {
		await page.open("/");
		await page.browser.wait(`document.querySelector("[data-account]") !== null`);
		await fn(page);
	} finally {
		await page.close(context);
	}
}

/** Anna's sign-ins left on the server, by id. */
function left(page: OpenedPage): Promise<readonly SignInId[]> {
	return page.server.host.root(
		async (ctx) =>
			(
				await (await ctx.get(SignIns, {})).rows.ofPersonByLastUse.page({ person: ids.person("anna") }, 10, ctx)
			).items.map(({ signIn }) => signIn),
		context,
	);
}

/** Another sign-in of Anna's, as another tab of the origin signing in again makes. */
function anotherTab(page: OpenedPage): Promise<{ readonly signIn: SignInId; readonly token: string }> {
	return page.server.host.root(
		async (ctx) =>
			(await ctx.get(SignIns, {})).issue(
				{
					person: ids.person("anna"),
					name: "anna",
					provider: "test",
					subject: "anna",
					label: "tab 2",
					kind: "browser",
				},
				ctx,
			),
		context,
	);
}

/** Opens the person's own modal route from the account and clicks its Sign out. */
async function signOut(page: OpenedPage): Promise<void> {
	await page.browser.click("[data-account]");
	await page.browser.click("[data-me] [data-me-sign-out]");
}

describe("signing the page out", { skip: BROWSER_SKIP }, () => {
	it("ends the sign-in on the server and loads the page signed out", async () => {
		await signedIn(async (page) => {
			await signOut(page);
			await page.browser.wait(`document.querySelector(".pi-roam-signed-out") !== null`);
			assert.equal(await page.browser.evaluate(TOKEN), null);
			assert.deepEqual(await left(page), []);
		});
	});

	it("keeps a token another tab kept meanwhile", async () => {
		await signedIn(async (page) => {
			const other = await anotherTab(page);
			// Another tab of the origin signed in again: the fetch is on its way when it stores its token.
			await page.browser.evaluate(`(() => {
				const real = window.fetch;
				window.fetch = (input, init) => {
					if (String(input).endsWith("/_pi-roam/sign-out")) localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(other.token)});
					return real(input, init);
				};
			})()`);
			await signOut(page);
			await page.browser.wait(
				`document.querySelector("[data-account]") !== null && ${TOKEN} === ${JSON.stringify(other.token)}`,
			);
		});
	});

	// Astra, ERNDL-1271 round 1, must 1: the click read the stored token, not the page's.
	it("ends the sign-in the page started with when another tab stored another before the click", async () => {
		await signedIn(async (page) => {
			const [mine] = await left(page);
			const other = await anotherTab(page);
			// The mark goes with this document: the wait below holds until the page loaded again.
			await page.browser.evaluate(
				`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(other.token)}); window.beforeSignOut = true`,
			);
			await signOut(page);
			// The page loads again on the other tab's sign-in, which stays; the page's own ended.
			await page.browser.wait(
				`window.beforeSignOut === undefined && document.querySelector("[data-account]") !== null && ${TOKEN} === ${JSON.stringify(other.token)}`,
			);
			assert.notEqual(mine, other.signIn);
			assert.deepEqual(await left(page), [other.signIn]);
		});
	});

	it("ends the sign-in the page started with when another tab forgot the stored token before the click", async () => {
		await signedIn(async (page) => {
			await page.browser.evaluate(`localStorage.removeItem(${JSON.stringify(SIGN_IN_STORAGE)})`);
			await signOut(page);
			await page.browser.wait(`document.querySelector(".pi-roam-signed-out") !== null`);
			assert.deepEqual(await left(page), []);
		});
	});
});
