// The memo control's contributor read by the child itself (`../hot-swap-memo/contract.web.ts`).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { ById } from "../hot-swap-memo/contract.web.ts";

export default defineFacet((_host, self) => {
	self.contribute(ById, () => {});
});
