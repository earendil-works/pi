// The crate plugin's web facet: the crate registered on the page (no look of its own).

import { defineFacet } from "@earendil-works/p4/v1";
import { thingPage } from "@earendil-works/p4/v1/web";
import { Crate } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingPage(self, Crate);
});
