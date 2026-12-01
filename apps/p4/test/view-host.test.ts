// The view host (`src/api/v1/view-host.ts`), in a browser on the base probe (`test/plugins/base-probe/`): with no
// provider, `openTarget(workspace, "settings")` is the page host's default, a history step to `/w/<ws>/settings` that
// Back returns from; under a `ViewHostProvider` the call goes to that host and the address stays. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, openPage } from "@earendil-works/p4/v1/testing";

describe("the view host", { skip: BROWSER_SKIP }, () => {
	it("navigates by default, Back returns; a provider's host gets the call instead", async () => {
		const page = await openPage(
			{
				plugins: ["test/plugins/base-probe"],
				leaveOut: ["chrome"],
				as: { kind: "person", id: "anna", name: "Anna" },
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
			await browser.click(`[data-open-target="page"]`);
			await browser.wait(`location.pathname === "/w/w2/settings"`);
			await browser.back();
			await browser.wait(`location.pathname + location.search === "/w/pi?probe=host"`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
