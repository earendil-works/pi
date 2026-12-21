// The hot-swap probe's leak control (`test/hot-swap/controls.test.ts`): each facet hands a closure of its generation to
// a page-wide or process-wide holder and never takes it back, so every retired generation stays; the probe must report
// each with a retaining path through the holder.

import { defineFacet } from "@earendil-works/pi-roam/v1";

export default defineFacet(() => {
	// Never removed: the window keeps this generation's closure.
	addEventListener("hot-swap-leak", () => {});
});
