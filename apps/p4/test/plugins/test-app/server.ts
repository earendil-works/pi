// The test app's server facet: its workspace kinds registered, with no hooks of their own.

import { defineFacet } from "@earendil-works/p4/v1";
import { workspaceServer } from "@earendil-works/p4/v1/server";
import { TestApp, TestChild, TestNested, TestOther } from "./contract.ts";

export default defineFacet((host) => {
	for (const Kind of [TestApp, TestChild, TestOther, TestNested]) workspaceServer(host, Kind, {});
});
