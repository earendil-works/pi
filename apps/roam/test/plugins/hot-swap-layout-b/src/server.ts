// The hot-swap probe's layout control (`test/hot-swap-controls.test.ts`): a plugin whose facet lies in `src/` (a layout
// Chord's discovery accepts, plugins.md §1), leaking each generation's closure into a process-wide array: the probe must
// find and mark it, and report the leak.

import { defineFacet } from "@earendil-works/pi-roam/v1";

export default defineFacet(() => {
	const kept = globalThis as { hotSwapLayoutLeak?: (() => void)[] };
	kept.hotSwapLayoutLeak ??= [];
	kept.hotSwapLayoutLeak.push(() => {});
});
