// Hot swap of a plugin written for an earlier release (`hotSwapRun`, testing.md "Hot swap"): its server, worker and
// page facets ask for contracts as that release had them, hold them while they live, and are
// applied again and again. Each host keeps at most the current and the previous generation, and the page's hold is
// answered in the older version after every apply. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
// roam-test: service worker (live updates on the idle page)

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { hotSwapRun } from "../src/api/v1/testing/hot-swap/probe.ts";
import { assertClean } from "./hot-swap-built-ins.ts";
import { eventually } from "./until.ts";
import { installed } from "./written-for.ts";

/** Three applies of three facets, each step's garbage collected on three hosts. */
const BUILDS = { timeout: 300_000 };

describe("hot swap of a plugin written for an earlier release", { skip: BROWSER_SKIP }, () => {
	it("keeps nothing of older generations, and version 1 of what moved after every apply", BUILDS, async () => {
		const seen: string[] = [];
		const dir = await mkdtemp(join(tmpdir(), "hot-swap-released-"));
		after(() => rm(dir, { recursive: true }));
		const plugin = await installed("1.12.0/everywhere", join(dir, "plugins"), dir);
		const report = await hotSwapRun(
			{
				lane: "idle",
				plugins: [plugin],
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
