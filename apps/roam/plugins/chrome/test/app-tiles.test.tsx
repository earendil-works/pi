// The app list (`app-tiles.tsx`) on page stand-ins (`chrome-stand-ins.tsx`, the test app's tree with the tiles' test
// plugin and a second global app; ERNDL-1768): the app switcher's entries as rows, in its order (every app in plugin
// order), but for the app drawing the page; each row names its app, says Launch and is a link to where the switcher's
// entry goes (at home the app's home, on a path the place's arrival address in the app), a plain click moving the page
// there; under a framing host's link base each row's link is the base's, a plain click still on the page.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { LINK_BASE } from "../../../test/plugins/framing-host/link-base.ts";
import { A, chromeStandIns, N, PI } from "./chrome-stand-ins.tsx";

/** Every app but the tiles' own, in plugin order. */
const APPS = "roam-test-app.global roam-test-app.app roam-test-app.nested roam-test-home.launcher";

/** The tiles' apps, in order. */
const tiles = () =>
	[...document.querySelectorAll<HTMLElement>("[data-app-tile]")].map((tile) => tile.dataset.appTile).join(" ");

/** A tile's link. */
const hrefOf = (app: string) => document.querySelector(`[data-app-tile="${app}"]`)?.getAttribute("href");

/** Waits until the tiles are every app's but the drawing one. */
const tiled = () => waitFor(() => assert.equal(tiles(), APPS, "the tiles"));

let page: PageStandIns | undefined;
afterEach(async () => {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

describe("the app tiles on stand-ins", () => {
	for (const viewport of [DESKTOP, PHONE])
		it(`are the switcher's entries but the drawing app's, each a link where its entry goes (${viewport.phone ? "phone" : "desktop"})`, async () => {
			page = await chromeStandIns(
				{ address: "/?app=roam-test-tiles.app", plugins: ["test-tiles", "test-home"], viewport },
				context,
			);
			await tiled();
			assert.equal(document.querySelector('[data-app-tile="roam-test-app.nested"]')?.textContent, "NestedLaunch");
			assert.equal(hrefOf("roam-test-home.launcher"), "/?app=roam-test-home.launcher");
			const moves = page.log.moves.length;
			await page.user.click(document.querySelector<HTMLElement>('[data-app-tile="roam-test-home.launcher"]')!);
			await waitFor(() => assert.equal(page!.history.url, "/?app=roam-test-home.launcher", "the tile's app"));
			assert.deepEqual(
				page.log.moves.slice(moves).map(({ kind }) => kind),
				["push"],
				"a plain click moves the page, one push",
			);
		});

	it("keep the path on a target, every app listed but the drawing one (desktop)", async () => {
		page = await chromeStandIns(
			{ address: `/w/${PI}/${A}/${N}?app=roam-test-tiles.app`, plugins: ["test-tiles", "test-home"] },
			context,
		);
		await tiled();
		// Each tile links to the place's arrival address in its app.
		assert.equal(hrefOf("roam-test-home.launcher"), `/at/w/${N}?app=roam-test-home.launcher`);
		assert.equal(hrefOf("roam-test-app.app"), `/at/w/${N}?app=roam-test-app.app`);
		assert.equal(hrefOf("roam-test-app.nested"), `/at/w/${N}?app=roam-test-app.nested`);
	});

	it("link under a framing host's link base, a plain click still on the page (desktop)", async () => {
		page = await chromeStandIns(
			{ address: "/?app=roam-test-tiles.app", plugins: ["test-tiles", "test-home", "framing-host"] },
			context,
		);
		await tiled();
		await waitFor(() =>
			assert.equal(
				hrefOf("roam-test-app.app"),
				`${LINK_BASE}/?app=roam-test-app.app`,
				"a tile's href under the link base",
			),
		);
		await page.user.click(document.querySelector<HTMLElement>('[data-app-tile="roam-test-app.app"]')!);
		await waitFor(() => assert.equal(page!.history.url, "/?app=roam-test-app.app", "the click stays on the page"));
	});
});
