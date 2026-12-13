// The app tiles (`app-tiles.tsx`) in a browser: the app switcher's entries as tiles, in its order (every app in plugin
// order), but for the app drawing the page; each tile names its app and is a link to where the switcher's entry goes
// (at home the app's home; on a target its arrival address with the app picked, `?app=`, landing at its path kept
// with that app), a plain click navigating on the page. Desktop and phone. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE } from "@earendil-works/p4/v1/testing";
import { hrefIs } from "../../../test/plugins/framing-host/href-is.ts";
import { LINK_BASE } from "../../../test/plugins/framing-host/link-base.ts";
import { at, chromePage, pathTo } from "./chrome-page.ts";

/** The tiles' apps, in order. */
const TILES = `[...document.querySelectorAll("[data-app-tile]")].map((e) => e.dataset.appTile).join(" ")`;

/** Waits until the tiles are `expected`. */
async function tiles(page: OpenedPage, expected: string): Promise<void> {
	await page.browser.wait(`${TILES} === ${JSON.stringify(expected)}`);
}

/** A tile's link. */
function hrefOf(page: OpenedPage, app: string): Promise<string | null> {
	return page.browser.evaluate(`document.querySelector('[data-app-tile="${app}"]').getAttribute("href")`);
}

/** The test plugin drawing the tiles, and a second global app. */
const PLUGINS = ["test/plugins/test-tiles", "test/plugins/test-home"];

describe("the app tiles", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`are the switcher's entries but the drawing app's, each a link where its entry goes (${form})`, async () => {
			await chromePage(
				"anna",
				async (page) => {
					await page.open("/?app=p4-test-tiles.app");
					await tiles(page, "p4-test-app.global p4-test-app.app p4-test-app.nested p4-test-home.launcher");
					// Each tile: the app's title, nothing more.
					assert.equal(
						await page.browser.evaluate(
							`document.querySelector('[data-app-tile="p4-test-app.nested"]').textContent`,
						),
						"Nested",
					);
					assert.equal(await hrefOf(page, "p4-test-home.launcher"), "/?app=p4-test-home.launcher");
					await page.browser.click(`[data-app-tile="p4-test-home.launcher"]`);
					await at(page, "/?app=p4-test-home.launcher");
					assert.deepEqual(page.browser.errors, []);
				},
				{ viewport, plugins: PLUGINS },
			);
		});
	}

	it("keep the path on a target, every app listed but the drawing one (desktop)", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, N }) => {
				await page.open(pathTo([pi, A, N], "?app=p4-test-tiles.app"));
				await tiles(page, "p4-test-app.global p4-test-app.app p4-test-app.nested p4-test-home.launcher");
				// A target's link is its arrival address by its ids alone, the app picked.
				assert.equal(await hrefOf(page, "p4-test-home.launcher"), `/at/w/${N}?app=p4-test-home.launcher`);
				assert.equal(await hrefOf(page, "p4-test-app.app"), `/at/w/${N}?app=p4-test-app.app`);
				assert.equal(await hrefOf(page, "p4-test-app.nested"), `/at/w/${N}?app=p4-test-app.nested`);
				// It lands at the path kept, with the app.
				await page.browser.click(`[data-app-tile="p4-test-home.launcher"]`);
				await at(page, pathTo([pi, A, N], "?app=p4-test-home.launcher"));
			},
			{ plugins: PLUGINS },
		);
	});

	it("link under a framing host's link base, a plain click still on the page (desktop)", async () => {
		await chromePage(
			"anna",
			async (page) => {
				await page.open("/?app=p4-test-tiles.app");
				// Every tile in place first: a click aimed while the grid still fills lands on a neighbour.
				await tiles(page, "p4-test-app.global p4-test-app.app p4-test-app.nested p4-test-home.launcher");
				const path = "/?app=p4-test-app.app";
				await hrefIs(
					() =>
						page.browser.evaluate<string | null>(
							`document.querySelector('[data-app-tile="p4-test-app.app"]')?.getAttribute("href") ?? null`,
						),
					`${LINK_BASE}${path}`,
					"a tile's href under the link base",
				);
				await page.browser.click(`[data-app-tile="p4-test-app.app"]`);
				await at(page, path);
			},
			{ plugins: [...PLUGINS, "test/plugins/framing-host"] },
		);
	});
});
