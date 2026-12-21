// The test process's facet build cache (Chord's `FacetCache`; its decision "A facet build cache for test harnesses"):
// the facets the run's test processes build for the checkout's plugins (the built-in ones; test plugins only through
// `pluginFacet` and `testPlugin`: a test server finds its test plugins through a root of links it makes per server,
// outside the checkout, so they build every time), kept in the run's own directory, which the run's runner makes, names
// in `PI_ROAM_FACET_CACHE` and removes when the run ends (`scripts/test.ts`). Its contract is the build memo's: a test
// process never edits the checkout (tests edit copies, which build every time). Without the variable every test server
// builds its own facets (a test file run alone); none in a release. One per test process: the harness is never
// reloaded, so module-level by design, as the build memo is.

import { resolve } from "node:path";
import { FacetCache } from "@earendil-works/chord/plugins";
import { INSTALLED, ROOT } from "../../../install.ts";

/** The run's facet cache over the checkout, when the run made one. */
export const FACET_CACHE: FacetCache | undefined =
	INSTALLED || process.env.PI_ROAM_FACET_CACHE === undefined
		? undefined
		: new FacetCache({ dir: process.env.PI_ROAM_FACET_CACHE, under: [resolve(ROOT, "..", "..")] });
