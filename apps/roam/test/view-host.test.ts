// The view host's provider (`ViewHostProvider`, the things plugin's `view-host.ts` through `/v1/web`), in a browser on
// the base probe (`test/plugins/base-probe/`): under a provider a part's `useLinks().open` goes to that host and the
// address stays; its `replace` is the provider's `open` (a provider keeps no history of the page's). The page's own host
// (navigating by the full path) is the things plugin's `view-host.test.ts`. Skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, ids, openPage } from "@earendil-works/pi-roam/v1/testing";

describe("the view host's provider", { skip: BROWSER_SKIP }, () => {
	it("gets the call of a part below it, a replace as its open, and the address stays", async () => {
		const page = await openPage(
			{
				plugins: ["test/plugins/base-probe"],
				leaveOut: ["chrome"],
				as: { kind: "person", person: ids.person("anna"), name: "Anna" },
				viewport: DESKTOP,
			},
			context,
		);
		const { browser } = page;
		try {
			await page.open("/w/pi?probe=host");
			await browser.click(`[data-open-target="provided"]`);
			await browser.wait(`document.querySelector("[data-recorded]").textContent === "1 open:w2:settings"`);
			await browser.click(`[data-replace-target="provided"]`);
			await browser.wait(`document.querySelector("[data-recorded]").textContent === "2 open:w2:settings"`);
			assert.equal(await browser.evaluate("location.pathname + location.search"), "/w/pi?probe=host");
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
