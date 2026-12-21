// The late-successor control's late contributor: an object's component in `Late`, so a reload's successor contributes
// it only once it is live, after the reload resolved.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Late } from "../hot-swap-reader/contract.web.ts";

export default defineFacet((host) => {
	contribute(host, "roam-test-hot-swap-late.page", (self) => {
		self.contribute(Late, () => <span data-hot-swap-late="" />);
	});
});
