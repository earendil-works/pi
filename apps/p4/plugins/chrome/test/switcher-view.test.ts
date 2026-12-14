// The switcher's view of a place in another app, in a browser, on a desktop and on a phone: a reload keeps the view
// (the address names it); an old `?pick=` address names nothing, so the page resolves the place's own app in place (no
// step); π goes Home. An entry showing the place in another app and lasting until a move reaches a workspace opening
// with another app, Back and Forward stepping through each, is `switcher-view.test.tsx`'s (ERNDL-1768). Skipped
// without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, type OpenedPage, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import { at, chromePage, pathTo } from "./chrome-page.ts";

const NESTED = "p4-test-app.nested";
const GLOBAL = "p4-test-app.global";

const LOOKS: readonly { readonly name: string; readonly viewport: Viewport | undefined }[] = [
	{ name: "desktop", viewport: undefined },
	{ name: "phone", viewport: PHONE },
];

/** Waits for `app` drawing the page with its path ending at `id`. */
async function drawn(page: OpenedPage, app: string, id: string): Promise<void> {
	await page.browser.wait(
		`(({ dataset: d }) => d.choice === "app" && d.path.endsWith("${id}"))(document.querySelector('[data-app="${app}"]') ?? { dataset: {} })`,
	);
}

/** The history's index now. */
async function index(page: OpenedPage): Promise<number> {
	return (await page.browser.history()).index;
}

describe("the switcher's view of a place in another app", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS) {
		it(`keeps the view over a reload; an old ?pick= resolves to the place's own app in place; π goes Home (${look.name})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A, N }) => {
					await page.open(pathTo([pi, A, N], `?app=${GLOBAL}`));
					await drawn(page, GLOBAL, N);
					await page.browser.reload();
					await at(page, pathTo([pi, A, N], `?app=${GLOBAL}`));
					await drawn(page, GLOBAL, N);
					await page.open(pathTo([pi, A, N], `?pick=${GLOBAL}`));
					const opened = await index(page);
					await at(page, pathTo([pi, A, N], `?app=${NESTED}`));
					assert.equal(await index(page), opened, "resolved in place, no step");
					await page.browser.click("[data-switcher-pi]");
					// Home names no app, so the page host resolves it: its first app, named with `?app=`.
					await at(page, `/?app=${GLOBAL}`);
					await page.browser.back();
					await at(page, pathTo([pi, A, N], `?app=${NESTED}`));
				},
				{ viewport: look.viewport },
			);
		});
	}
});
