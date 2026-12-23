// An app drawing a place it can't show (`app-cannot-show.tsx`, `AppCannotShow`; target §21) in a browser on the test
// app, whose `roam-test-app.app` shows only targets below one of its kind's places, at a phone's width: "<App> can't show
// <place>." with the place's name, Open with its default (a 48 px target) replacing the address with the target's own
// view (`["replaceState"]`, so Back skips the screen that couldn't show it). The rest in a component test
// (`app-cannot-show.component.test.tsx`): the desktop's run, the other apps as tiles, the app's start. Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, type OpenedPage, PHONE } from "@earendil-works/pi-roam/v1/testing";

import { at, historyMoves, pathTo, recordHistory } from "../../../test/page-tools.ts";
import { paging, personOf } from "../../../test/test-app-page.ts";

const CANNOT = "[data-things-app-cannot-show='roam-test-app.app']";

/** The text of the first element matching `selector`. */
function text(page: OpenedPage, selector: string): Promise<string | undefined> {
	return page.browser.evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent`);
}

describe("an app that can't show a place", { skip: BROWSER_SKIP }, () => {
	it("says so with the place's name, Open with its default replacing the address, a phone's 48 px target", async () => {
		await paging(
			"anna",
			async (page, tree, writes) => {
				const { pi } = tree;
				// A place Anna is in: nothing on its path opens with the test app.
				const place = await writes.workspace("Place", pi);
				await writes.role(personOf(tree, "anna"), "editor", { workspace: place });
				// The address its own view resolves to, with no app named.
				await page.open(pathTo([pi, place]));
				await page.browser.wait(`location.search.startsWith("?view=")`);
				const own = await page.browser.evaluate<string>("location.pathname + location.search");
				await recordHistory(page);
				await page.open(pathTo([pi, place], "?app=roam-test-app.app"));
				await page.browser.wait(`document.querySelector(${JSON.stringify(CANNOT)}) !== null`);
				assert.equal(await text(page, `${CANNOT} h2`), "App can't show Place.");
				const button = `${CANNOT} [data-things-open-default]`;
				await page.browser.wait(`document.querySelector(${JSON.stringify(button)})?.disabled === false`);
				const height = await page.browser.evaluate<number>(
					`document.querySelector(${JSON.stringify(button)}).getBoundingClientRect().height`,
				);
				assert.ok(height >= 48, `Open with its default is ${height} px high`);
				const moves = (await historyMoves(page)).length;
				await page.browser.click(button);
				await at(page, own);
				assert.deepEqual((await historyMoves(page)).slice(moves), ["replaceState"]);
				assert.equal(await page.browser.evaluate(`document.querySelector(${JSON.stringify(CANNOT)})`), null);
			},
			{ viewport: PHONE, chrome: true, plugins: ["test/plugins/test-home"] },
		);
	});
});
