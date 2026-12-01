// `/v1/web`'s components as tokens (`src/api/v1/web.ts`), in a browser on the base probe (`test/plugins/base-probe/`):
// a token renders as written, `<Placed label="placed" />`, the implementation a plugin contributed for it; a token no
// plugin implements renders nothing. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, openPage } from "@earendil-works/p4/v1/testing";

describe("component tokens", { skip: BROWSER_SKIP }, () => {
	it("render the implementation `Components` has, and nothing while none does", async () => {
		const page = await openPage(
			{
				plugins: ["test/plugins/base-probe"],
				leaveOut: ["chrome"],
				as: { kind: "person", id: "anna", name: "Anna" },
				viewport: DESKTOP,
			},
			context,
		);
		try {
			await page.open("/w/pi?probe=component");
			await page.browser.wait(`document.querySelector("[data-placed]")?.textContent === "placed"`);
			assert.equal(
				await page.browser.evaluate(`document.querySelector("[data-component-probe]").children.length`),
				1,
			);
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
