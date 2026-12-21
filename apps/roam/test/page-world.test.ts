// The page tools of the components' tests (`page-world.ts`) in a browser: `recordAttribute` sees every distinct value
// an attribute took, also values set and replaced within one task (in no defined order). Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, pageWorld } from "@earendil-works/pi-roam/v1/testing";

import { attributeValues, recordAttribute, THINGS_PROBE } from "./page-tools.ts";

describe("the components' page tools", { skip: BROWSER_SKIP }, () => {
	// Astra (ERNDL-1311 polish, round 1): values set in one task come in another order than set.
	it("recordAttribute sees each value an attribute took, also those replaced within one task", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			await recordAttribute(w.page, "data-probe-value");
			await w.probe("settings");
			await w.page.browser.evaluate(
				`{ const element = document.createElement("span"); document.body.append(element); for (const value of ["a", "b", "c"]) element.dataset.probeValue = value; }`,
			);
			assert.deepEqual([...(await attributeValues(w.page, "data-probe-value"))].sort(), ["a", "b", "c"]);
		} finally {
			await w.close();
		}
	});
});
