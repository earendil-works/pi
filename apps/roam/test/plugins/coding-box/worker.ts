// The coding box's binding for a worker holding the Machine interface in a session on the box.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { CodingBox } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingHarness(self, CodingBox);
});
