// An app drawing a place it can't show (`app-cannot-show.tsx`, `AppCannotShow`; target §21), in a browser on the test
// app, whose `p4-test-app.app` shows only targets below one of its kind's places: "<App> can't show <place>." with the
// place's name (a workspace's, a thing's), Open with its default replacing the address with the target's own view (the
// one the page host resolves with no app named: `["replaceState"]`, so Back skips the screen that couldn't show it),
// then the other apps as tiles, the drawing app's left out, a tile a push keeping the path with its app picked
// (`?pick=`), Back returning; 48 px targets on a phone; also at the app's start, a place opening with it. Desktop and
// phone. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, ids, type OpenedPage, PHONE } from "@earendil-works/p4/v1/testing";
import { at, historyMoves, paging, pathTo, personOf, recordHistory } from "./test-app-page.ts";

const CANNOT = "[data-things-app-cannot-show='p4-test-app.app']";

/** The text of the first element matching `selector`. */
function text(page: OpenedPage, selector: string): Promise<string | undefined> {
	return page.browser.evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent`);
}

describe("an app that can't show a place", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`says so with the place's name, Open with its default replacing the address (${form})`, async () => {
			await paging(
				"anna",
				async (page, tree, writes) => {
					const { pi } = tree;
					// A plain place Anna is in: nothing on its path opens with the test app.
					const plain = await writes.workspace("Plain", pi);
					await writes.role(personOf(tree, "anna"), "editor", { workspace: plain });
					// The address its own view resolves to, with no app named.
					await page.open(pathTo([pi, plain]));
					await page.browser.wait(`location.search.startsWith("?view=")`);
					const own = await page.browser.evaluate<string>("location.pathname + location.search");
					await recordHistory(page);
					await page.open(pathTo([pi, plain], "?app=p4-test-app.app"));
					await page.browser.wait(`document.querySelector(${JSON.stringify(CANNOT)}) !== null`);
					assert.equal(await text(page, `${CANNOT} h2`), "App can't show Plain.");
					const button = `${CANNOT} [data-things-open-default]`;
					await page.browser.wait(`document.querySelector(${JSON.stringify(button)})?.disabled === false`);
					if (viewport.phone) {
						const height = await page.browser.evaluate<number>(
							`document.querySelector(${JSON.stringify(button)}).getBoundingClientRect().height`,
						);
						assert.ok(height >= 48, `Open with its default is ${height} px high`);
					}
					const moves = (await historyMoves(page)).length;
					await page.browser.click(button);
					await at(page, own);
					assert.deepEqual((await historyMoves(page)).slice(moves), ["replaceState"]);
					assert.equal(await page.browser.evaluate(`document.querySelector(${JSON.stringify(CANNOT)})`), null);
				},
				{ viewport, chrome: true, plugins: ["test/plugins/test-home"] },
			);
		});

		it(`offers the other apps as tiles, a tile a push keeping the path, Back returning (${form})`, async () => {
			await paging(
				"anna",
				async (page, tree, writes) => {
					const { pi } = tree;
					const plain = await writes.workspace("Plain", pi);
					await writes.role(personOf(tree, "anna"), "editor", { workspace: plain });
					const plans = await writes.thing("Plans", { workspace: plain });
					const start = pathTo([pi, plain], `/t/${plans}?app=p4-test-app.app`);
					await recordHistory(page);
					await page.open(start);
					await page.browser.wait(`document.querySelector(${JSON.stringify(CANNOT)}) !== null`);
					// A thing's own name.
					assert.equal(await text(page, `${CANNOT} h2`), "App can't show Plans.");
					const tiles = `[...document.querySelectorAll("${CANNOT} [data-app-tile]")].map((e) => e.dataset.appTile).join(" ")`;
					await page.browser.wait(`${tiles} === "p4-test-app.global p4-test-app.nested p4-test-home.launcher"`);
					const moves = (await historyMoves(page)).length;
					await page.browser.click(`${CANNOT} [data-app-tile="p4-test-home.launcher"]`);
					// A tile is the switcher's pick: `?pick=`.
					await at(page, pathTo([pi, plain], `/t/${plans}?pick=p4-test-home.launcher`));
					assert.deepEqual((await historyMoves(page)).slice(moves), ["pushState"]);
					await page.browser.back();
					await at(page, start);
					await page.browser.wait(`document.querySelector(${JSON.stringify(CANNOT)}) !== null`);
				},
				{ viewport, chrome: true, plugins: ["test/plugins/test-home"] },
			);
		});
	}

	// Astra, ERNDL-1550 round 1: at its own start (no focus) the kind-bound test app drew a place not of its kind.
	it("says so at a place that opens with it but isn't of its kind, the app's start", async () => {
		await paging(
			"anna",
			async (page, tree, writes) => {
				const plain = await writes.workspace("Plain", tree.pi);
				await writes.role(personOf(tree, "anna"), "editor", { workspace: plain });
				const app = ids.view("p4-test-app.app");
				await writes.store((s, ctx) => s.setOpensWith({ workspace: plain, opensWith: { kind: "app", app } }, ctx));
				const path = pathTo([tree.pi, plain]);
				await page.open(path);
				await at(page, `${path}?app=${app}`);
				await page.browser.wait(`document.querySelector(${JSON.stringify(CANNOT)}) !== null`);
				assert.equal(await text(page, `${CANNOT} h2`), "App can't show Plain.");
			},
			{ chrome: true },
		);
	});
});
