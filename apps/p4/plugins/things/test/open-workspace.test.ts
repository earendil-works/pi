// Leaving for a workspace's own address (`open-workspace.ts`), in a browser on the base probe
// (`test/plugins/base-probe/`): `useOpenWorkspace()`'s `open(workspace)` is a history step to `/w/<workspace>` that
// Back returns from. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, openPage } from "@earendil-works/p4/v1/testing";

describe("useOpenWorkspace", { skip: BROWSER_SKIP }, () => {
	it("opens the workspace's own address as a history step, which Back returns from", async () => {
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
			await page.open("/w/pi?probe=open");
			await browser.wait(`document.querySelector("[data-open-workspace]") !== null`);
			const before = await browser.history();
			await browser.click("[data-open-workspace]");
			await browser.wait(`location.pathname + location.search === "/w/w2"`);
			const after = await browser.history();
			assert.equal(after.urls.length, before.urls.length + 1, JSON.stringify(after));
			assert.equal(after.index, before.index + 1);
			await browser.back();
			await browser.wait(`location.pathname + location.search === "/w/pi?probe=open"`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
