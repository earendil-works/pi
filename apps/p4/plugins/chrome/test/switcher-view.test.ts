// The switcher's view of a place in another app, in a browser, on a desktop and on a phone: an entry shows the place
// the page is at in that app (`?app=`, one push), and lasts until a move reaches a workspace whose own Opens with names
// another app: a place with none of its own opens in it too, one that opens with an app in that app, Back and Forward
// stepping through each; a reload keeps the view (the address names it); an old
// `?pick=` address names nothing, so the page resolves the place's own app in place (no step); π goes Home. Skipped
// without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, type OpenedPage, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import { at, chromePage, pathTo } from "./chrome-page.ts";

const NESTED = "p4-test-app.nested";
const GLOBAL = "p4-test-app.global";
const APP = "p4-test-app.app";

const LOOKS: readonly { readonly name: string; readonly viewport: Viewport | undefined }[] = [
	{ name: "desktop", viewport: undefined },
	{ name: "phone", viewport: PHONE },
];

/** Picks `app` from the switcher. */
async function switchTo(page: OpenedPage, app: string): Promise<void> {
	await page.browser.click("[data-switcher]");
	await page.browser.click(`[data-switcher-popup] [data-switcher-app="${app}"]`);
}

/** Opens the workspace `id` through the app's opening probe (`useLinks().open`, naming no destination). */
async function openById(page: OpenedPage, id: string): Promise<void> {
	await page.browser.evaluate(`document.querySelector('[data-open-id]').value = ${JSON.stringify(id)}`);
	await page.browser.click("[data-open-target]");
}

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
		it(`shows the place in that app; moves stay in it until a place opening with another app; Back steps back (${look.name})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A, C, N, O }) => {
					await page.open(pathTo([pi, A, C]));
					await at(page, pathTo([pi, A, C], `?app=${APP}`));
					const start = await index(page);
					await switchTo(page, GLOBAL);
					await at(page, pathTo([pi, A, C], `?app=${GLOBAL}`));
					await drawn(page, GLOBAL, C);
					assert.equal(await index(page), start + 1);
					// O has no Opens with of its own (A's above it doesn't count): the move stays in the app picked.
					await openById(page, O);
					await at(page, pathTo([pi, A, O], `?app=${GLOBAL}`));
					await drawn(page, GLOBAL, O);
					assert.equal(await index(page), start + 2);
					// N opens with the nested app: the move goes there.
					await openById(page, N);
					await at(page, pathTo([pi, A, N], `?app=${NESTED}`));
					await drawn(page, NESTED, N);
					assert.equal(await index(page), start + 3);
					await page.browser.back();
					await at(page, pathTo([pi, A, O], `?app=${GLOBAL}`));
					await drawn(page, GLOBAL, O);
					await page.browser.back();
					await at(page, pathTo([pi, A, C], `?app=${GLOBAL}`));
					await page.browser.forward();
					await at(page, pathTo([pi, A, O], `?app=${GLOBAL}`));
					await drawn(page, GLOBAL, O);
					await page.browser.back();
					await at(page, pathTo([pi, A, C], `?app=${GLOBAL}`));
					await drawn(page, GLOBAL, C);
					await page.browser.back();
					await at(page, pathTo([pi, A, C], `?app=${APP}`));
					assert.equal(await index(page), start);
				},
				{ viewport: look.viewport },
			);
		});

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
