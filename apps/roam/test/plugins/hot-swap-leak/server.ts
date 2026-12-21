// The leak control's server facet (`web.tsx`): a closure of its generation in a process-wide array.

import { defineFacet } from "@earendil-works/pi-roam/v1";

export default defineFacet(() => {
	const kept = globalThis as { hotSwapLeak?: (() => void)[] };
	kept.hotSwapLeak ??= [];
	kept.hotSwapLeak.push(() => {});
});
