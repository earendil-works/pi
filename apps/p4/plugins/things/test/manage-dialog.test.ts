// The manage dialog (`manage-dialog.tsx`) in a browser: What is here or a thing's Share dialog in a sheet (a modal on
// a desktop, a full-screen drawer on a phone), opened as a history step with the same address; its close button and
// Back close it and call `onClose`. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { pageWorld, thingRow } from "./page-world.ts";

describe("ManageDialog", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`What is here in a ${viewport.phone ? "drawer" : "modal"}; closed by its button and by Back`, async () => {
			const w = await pageWorld({ viewport });
			try {
				await w.list("things.managed-things-list", { workspace: w.team, of: "", from: "here" }, [
					thingRow("a", "Plan"),
				]);
				await w.list("things.managed-things-list", { workspace: w.team, of: "", from: "above" }, []);
				await w.probe("manage-what");
				await w.shows(
					`[data-sheet-frame="${viewport.phone ? "drawer" : "modal"}"] [data-things-manage="what"] [data-things-row="a"]`,
				);
				await w.page.browser.settled("[data-sheet-frame]");
				await w.page.browser.click("[data-sheet-close]");
				await w.shows("[data-closed]");
				await w.page.browser.click("[data-open-dialog]");
				await w.shows(`[data-things-manage="what"]`);
				await w.page.browser.back();
				await w.shows("[data-closed]");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
