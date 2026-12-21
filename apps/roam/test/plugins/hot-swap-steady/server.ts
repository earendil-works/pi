// The hot-swap probe's steady plugin (`test/hot-swap-controls.test.ts`): a server facet that keeps nothing past its
// generation, left in place when a control removes another plugin, so the apply after the removal checks it.

import { defineFacet } from "@earendil-works/pi-roam/v1";

export default defineFacet(() => {});
