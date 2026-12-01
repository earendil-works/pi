// Where something comes from (`from-label.tsx`) in a browser: "set here", "from <name>" for a workspace above the
// reader is present in, "from above" for one they aren't (the hidden-names rule: the name never reaches the page).
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { pageWorld } from "./page-world.ts";

describe("FromLabel", { skip: BROWSER_SKIP }, () => {
	it("says set here, from a named workspace, or from above", async () => {
		const w = await pageWorld();
		try {
			for (const [origin, text] of [
				[{ kind: "here" }, "set here"],
				[{ kind: "above", workspace: "c", name: "Coding" }, "from Coding"],
				[{ kind: "aboveUnnamed" }, "from above"],
			] as const) {
				await w.probe("from", { origin: JSON.stringify(origin) });
				await w.shows(`[data-things-from="${origin.kind}"]`);
				assert.equal(await w.page.browser.text("[data-things-from]"), text);
			}
		} finally {
			await w.close();
		}
	});
});
