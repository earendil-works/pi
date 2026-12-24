// Hot swap of every built-in plugin, lane `together` (`hotSwapRun`, testing.md "Hot swap"): every facet of a copy of
// the built-in plugins marked with generation tokens; each apply edits them all and the page is toured between; after
// every apply each host (the page, the server, a session's worker) runs the current generation and keeps at most the
// current and the previous generation. A retained generation fails with the report (its retaining path) as the
// message. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
// roam-test: service worker (live updates to all plugins together)

import { describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { builtInsCollected } from "./hot-swap-built-ins.ts";

/** Three applies of every built-in facet with a tour between, each step's garbage collected on three hosts. */
const BUILDS = { timeout: 900_000 };

describe("hot swap of every built-in plugin, together", { skip: BROWSER_SKIP }, () => {
	it(
		"keeps at most the current and the previous generation on any host, the page toured between applies",
		BUILDS,
		async () => {
			await builtInsCollected("together");
		},
	);
});
