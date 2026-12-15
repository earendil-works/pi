// The test process's facet build cache (Chord's `FacetCache`; its decision "A facet build cache for test harnesses"):
// the facets the run's test processes build for the checkout's plugins (the built-in ones, the test plugins), kept in
// the run's own directory, which the run's runner makes, names in `P4_FACET_CACHE` and removes when the run ends
// (`scripts/facet-cache-run.ts`). Its contract is the build memo's: a test process never edits the checkout (tests edit
// copies, which build every time). Without the variable every test server builds its own facets (a test file run
// alone); none in a release. One per test process: the harness is never reloaded, so module-level by design, as the
// build memo is.

import { resolve } from "node:path";
import { FacetCache } from "@earendil-works/chord/plugins";
import { INSTALLED, ROOT } from "../../../install.ts";

/** The run's facet cache over the checkout, when the run made one. */
export const FACET_CACHE: FacetCache | undefined =
	INSTALLED || process.env.P4_FACET_CACHE === undefined
		? undefined
		: new FacetCache({ dir: process.env.P4_FACET_CACHE, under: [resolve(ROOT, "..", "..")] });
