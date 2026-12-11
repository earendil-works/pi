// Where something comes from (`from-label.tsx`) in a browser: "set here" for none, "from <name>" for a workspace above
// on the reader's own path (its hold's name: present or inert there), "inherited" while that hold loads or for an id
// the reader may not hold (no name reaches the page). Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, ids, pageWorld } from "@earendil-works/p4/v1/testing";

import { onEveryPage, THINGS_PROBE } from "../../../test/page-tools.ts";

describe("FromLabel", { skip: BROWSER_SKIP }, () => {
	it("says set here, from a workspace on the reader's path by its name, or inherited", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			const elsewhere = await w.workspace("Elsewhere", w.pi);
			await w.store((s, ctx) => s.setPrivate({ workspace: ids.workspace(elsewhere), private: true }, ctx));
			const cases: readonly [Record<string, string>, string, string][] = [
				[{}, "here", "set here"],
				[{ from: w.team }, "above", "from Team"],
				[{ from: w.pi }, "above", "from Global"],
				[{ from: elsewhere }, "above", "inherited"],
			];
			for (const [params, marker, text] of cases) {
				await w.probe("from", params);
				await w.shows(`[data-things-from="${marker}"]`);
				await w.page.browser.wait(
					`document.querySelector("[data-things-from]")?.textContent === ${JSON.stringify(text)}`,
				);
				assert.equal(await w.page.browser.text("[data-things-from]"), text);
			}
		} finally {
			await w.close();
		}
	});
});

describe("FromLabel on every page", { skip: BROWSER_SKIP }, () => {
	onEveryPage("from-label", async (w) => {
		await w.probe("from", { from: w.pi });
		await w.page.browser.wait(`document.querySelector("[data-things-from]")?.textContent === "from Global"`);
	});
});
