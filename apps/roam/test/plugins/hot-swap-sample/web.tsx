// The hot-swap probe's clean sample (`test/hot-swap/controls.test.ts`): a facet per kind that keeps nothing past its
// generation. The controls change it (a setup that throws: kept on its old code) and remove it (every generation gone).

import { defineFacet } from "@earendil-works/pi-roam/v1";

export default defineFacet(() => {});
