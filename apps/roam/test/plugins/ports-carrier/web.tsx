// The test carrier's page facet (test code): both machine kinds registered on the page.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingPage } from "@earendil-works/pi-roam/v1/web";
import { Bare, Box } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingPage(self, Box);
	thingPage(self, Bare);
});
