// The memo control's contributor read through a memoized child's props (`../hot-swap-memo/contract.web.ts`).

import { defineFacet } from "@earendil-works/p4/v1";
import { ByProp } from "../hot-swap-memo/contract.web.ts";

export default defineFacet((_host, self) => {
	self.contribute(ByProp, () => {});
});
