// The late-successor control's plain contributor: its facet's component, in `Plain` from the reload's commit.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Plain } from "../hot-swap-reader/contract.web.ts";

export default defineFacet((_host, self) => {
	self.contribute(Plain, () => <span data-hot-swap-plain="" />);
});
