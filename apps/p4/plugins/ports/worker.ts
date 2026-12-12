// The ports plugin on a session's worker: the port forwards kind, registered so the session holds it.

import { defineFacet } from "@earendil-works/p4/v1";
import { thingHarness } from "@earendil-works/p4/v1/worker/harness";
import { PortsKind } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingHarness(self, PortsKind);
});
