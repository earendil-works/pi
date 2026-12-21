// The hot-swap probe's donor (`test/hot-swap-controls.test.ts`): a server plugin whose `value.ts` the consumer imports;
// the control removes it, and the consumer's rebuild then fails on the server.

import { defineFacet } from "@earendil-works/pi-roam/v1";

export default defineFacet(() => {});
