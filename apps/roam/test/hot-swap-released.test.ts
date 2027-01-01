// Hot swap of a plugin written for an earlier release (`hotSwapRun`, testing.md "Hot swap"): its server, worker and
// page facets ask for contracts under the names that release had (`moved.json`), hold them while they live, and are
// applied again and again. Each host keeps at most the current and the previous generation, and the page's hold is
// answered in the older version after every apply. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
// roam-test: service worker (live updates on the idle page)

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { hotSwapRun } from "../src/api/v1/testing/hot-swap/probe.ts";
import { assertClean } from "./hot-swap-built-ins.ts";
import { eventually } from "./until.ts";

const EVERYWHERE = fileURLToPath(new URL("./plugins-by-release/1.12.0/everywhere/", import.meta.url));

/** Three applies of three facets, each step's garbage collected on three hosts. */
const BUILDS = { timeout: 300_000 };

describe("hot swap of a plugin written for an earlier release", { skip: BROWSER_SKIP }, () => {
	it("keeps nothing of older generations, and version 1 of what moved after every apply", BUILDS, async () => {
		const seen: string[] = [];
		const report = await hotSwapRun(
			{
				lane: "idle",
				plugins: [EVERYWHERE],
				afterStep: async (page, step) => {
					const status = await eventually(() =>
						page.browser.evaluate<string | null>("document.documentElement.dataset.everywhere ?? null"),
					);
					seen.push(`${step}: ${status}`);
				},
			},
			context,
		);
		assertClean(report);
		assert.deepEqual([...report.marked].sort(), ["everywhere/server", "everywhere/web", "everywhere/worker"]);
		assert.ok(seen.length >= 3 && seen.every((each) => /: 1 \w+$/.test(each)), seen.join("\n"));
	});
});
