// Hot swap of each built-in plugin alone (`hotSwapRun` lane `alone`, testing.md "Hot swap"): every facet of a copy of
// the built-in plugins marked, one plugin applied twice, the others untouched; after each apply every host keeps at
// most the current and the previous generation of any plugin (an unchanged plugin or the base keeping a reloaded one's
// values shows only here). One case per built-in plugin, split over jobs (about 9 minutes in all). Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
// roam-test: parts 8 (a case per built-in plugin, 10 to 25 s each)
// roam-test: heavy (applies with builds, once per built-in plugin: a few at once, scripts/test-plan.ts)
// roam-test: service worker (live updates to one plugin at a time)

import { readdirSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { builtInsCollected } from "./hot-swap-built-ins.ts";
import { inThisPart } from "./test-part.ts";

/** The built-in plugins: each folder of the built-in root (the probe's discovery checks each one's facets). */
const BUILT_INS = readdirSync(fileURLToPath(new URL("../plugins/", import.meta.url)), { withFileTypes: true })
	.filter((entry) => entry.isDirectory())
	.map((entry) => entry.name)
	.sort();

/** One plugin's two applies, each step's garbage collected on three hosts: about a minute alone. */
const BUILDS = { timeout: 600_000 };

describe("hot swap of each built-in plugin alone", { skip: BROWSER_SKIP }, () => {
	for (const plugin of inThisPart(BUILT_INS)) {
		it(`keeps at most the current and the previous generation on any host: ${plugin}`, BUILDS, async () => {
			await builtInsCollected("alone", { alone: [plugin], applies: 2 });
		});
	}
});
