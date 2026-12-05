// The view host's provider (`ViewHostProvider`, the things plugin's `view-host.ts` through `/v1/web`), in a browser on
// the base probe (`test/plugins/base-probe/`): under a provider a part's `openTarget` goes to that host and the address
// stays. The page's own host (navigating by the full path) is the things plugin's `view-host.test.ts`. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, openPage } from "@earendil-works/p4/v1/testing";

describe("the view host's provider", { skip: BROWSER_SKIP }, () => {
	it("gets the call of a part below it, and the address stays", async () => {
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
			await browser.wait(`document.querySelector("[data-recorded]").textContent === "w2:settings"`);
			assert.equal(await browser.evaluate("location.pathname + location.search"), "/w/pi?probe=host");
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
