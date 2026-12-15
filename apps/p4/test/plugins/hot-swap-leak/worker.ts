// The leak control's worker facet (`web.tsx`): a closure of its generation in a process-wide array.

import { defineFacet } from "@earendil-works/p4/v1";

export default defineFacet(() => {
	const kept = globalThis as { hotSwapLeak?: (() => void)[] };
	kept.hotSwapLeak ??= [];
	kept.hotSwapLeak.push(() => {});
});
