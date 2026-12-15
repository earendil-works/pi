// The test process's facet build cache (Chord's `FacetCache`; its decision "A facet build cache for test harnesses"):
// the facets the run's test processes build, kept in the run's own directory, which the run's runner makes, names in
// `P4_FACET_CACHE` and removes when the run ends (`scripts/facet-cache-run.mjs`). Without it every test server builds
// its own facets (a test file run alone). One per test process: the harness is never reloaded, so module-level by
// design, as the build memo is.

import { FacetCache } from "@earendil-works/chord/plugins";

/** The run's facet cache, when the run made one. */
export const FACETS: FacetCache | undefined =
	process.env.P4_FACET_CACHE === undefined ? undefined : new FacetCache({ dir: process.env.P4_FACET_CACHE });
