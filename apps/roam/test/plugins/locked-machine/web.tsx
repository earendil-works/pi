// The locked machine's page facet (test code): its kind registered on the page.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingPage } from "@earendil-works/pi-roam/v1/web";
import { Vault } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingPage(self, Vault);
});
