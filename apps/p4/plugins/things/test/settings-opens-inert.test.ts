// An app an inert row's Opens with names (`opens-with-choice.tsx`; target §18, §21) in a browser, on the test app's
// tree, at both widths: it draws for a guest below the row, rooted there, while the row's own place is not available
// to her. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";

import { paging } from "../../../test/test-app-page.ts";

describe("an app an inert row's Opens with names", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`an app named in an inert row's Opens with draws for a guest below it, rooted there (${viewport.phone ? "phone" : "desktop"})`, async () => {
			await paging(
				"kim",
				async (page, { pi, A, C }, writes) => {
					await writes.store((store, ctx) =>
						store.setOpensWith(
							{ workspace: A, opensWith: { kind: "app", app: ids.view("p4-test-app.global") } },
							ctx,
						),
					);
					await page.open(`/w/${pi}/${A}/${C}`);
					await page.browser.wait(`document.querySelector("[data-app]")?.dataset.app === "p4-test-app.global"`);
					assert.equal(await page.browser.evaluate(`document.querySelector("[data-app]").dataset.root`), A);
					// Kim is inert at A: A itself is not available to her.
					await page.open(`/w/${pi}/${A}`);
					await page.browser.wait(`document.querySelector("[data-things-not-available]") !== null`);
				},
				{ viewport },
			);
		});
	}
});
