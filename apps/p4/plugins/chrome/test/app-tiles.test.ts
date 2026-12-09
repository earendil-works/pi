// The app tiles (`app-tiles.tsx`) in a browser: the app switcher's entries as tiles, in its order, but for the app
// drawing the page and, at home, the one home resolves to: at home the global apps, then the anchored apps' roots the
// reader reaches; on a path the apps at their roots there first; each tile names the app and, for an anchored app, the
// workspace it opens, and is a link to where the switcher's entry goes (a plain click navigates on the page); a guest
// gets her own reach; under a framing host's link base each tile's `href` is under it. Desktop and phone. Skipped
// without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE } from "@earendil-works/p4/v1/testing";
import { hrefIs } from "../../../test/plugins/framing-host/href-is.ts";
import { LINK_BASE } from "../../../test/plugins/framing-host/link-base.ts";
import { at, chromePage, pathTo } from "./chrome-page.ts";

/** The tiles, `<app>@<root>` (a global app with no root). */
const TILES =
	`[...document.querySelectorAll("[data-app-tile]")]` +
	`.map((e) => e.dataset.appTile + "@" + (e.dataset.appTileRoot ?? "")).join(" ")`;

/** Waits until the tiles are `expected`. */
async function tiles(page: OpenedPage, expected: string): Promise<void> {
	await page.browser.wait(`${TILES} === ${JSON.stringify(expected)}`);
}

/**
 * The test plugin drawing the tiles, and a second global app (the test app's `p4-test-app.global` is home's, left out
 * at home as the switcher leaves it out).
 */
const PLUGINS = ["test/plugins/test-tiles", "test/plugins/test-home"];

describe("the app tiles", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`are the switcher's entries but the drawing app's, each a link where its entry goes (${form})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A, N }) => {
					await page.open("/?app=p4-test-tiles.app");
					await tiles(page, `p4-test-home.launcher@ p4-test-app.app@${A} p4-test-app.nested@${N}`);
					// Each tile: the app's title, an anchored app's root by its workspace's name.
					assert.equal(
						await page.browser.evaluate(`document.querySelector('[data-app-tile-root="${N}"]').textContent`),
						"NestedNested",
					);
					assert.equal(
						await page.browser.evaluate(
							`document.querySelector('[data-app-tile-root="${A}"]').getAttribute("href")`,
						),
						pathTo([pi, A], "?app=p4-test-app.app"),
					);
					await page.browser.click(`[data-app-tile-root="${A}"]`);
					await at(page, pathTo([pi, A], "?app=p4-test-app.app"));
					assert.deepEqual(page.browser.errors, []);
				},
				{ viewport, plugins: PLUGINS },
			);
		});
	}

	it("put the apps at their roots on the path first, keeping the path (desktop)", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, N }) => {
				await page.open(pathTo([pi, A, N], "?app=p4-test-tiles.app"));
				await tiles(
					page,
					`p4-test-app.app@${A} p4-test-app.nested@${N} p4-test-app.global@ p4-test-home.launcher@`,
				);
				assert.equal(
					await page.browser.evaluate(
						`document.querySelector('[data-app-tile="p4-test-home.launcher"]').getAttribute("href")`,
					),
					pathTo([pi, A, N], "?app=p4-test-home.launcher"),
				);
			},
			{ plugins: PLUGINS },
		);
	});

	it("give a guest her own reach (desktop)", async () => {
		await chromePage(
			"kim",
			async (page, { A }) => {
				await page.open("/?app=p4-test-tiles.app");
				await tiles(page, `p4-test-home.launcher@ p4-test-app.app@${A}`);
			},
			{ plugins: PLUGINS },
		);
	});

	it("link under a framing host's link base, a plain click still on the page (desktop)", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				await page.open("/?app=p4-test-tiles.app");
				const path = pathTo([pi, A], "?app=p4-test-app.app");
				await hrefIs(
					() =>
						page.browser.evaluate<string | null>(
							`document.querySelector('[data-app-tile-root="${A}"]')?.getAttribute("href") ?? null`,
						),
					`${LINK_BASE}${path}`,
					"a tile's href under the link base",
				);
				await page.browser.click(`[data-app-tile-root="${A}"]`);
				await at(page, path);
			},
			{ plugins: [...PLUGINS, "test/plugins/framing-host"] },
		);
	});
});
