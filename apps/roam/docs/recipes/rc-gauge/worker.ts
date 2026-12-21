// The gauge plugin on a session's worker: the manual meter registered (no tools of its own), so the holding can hold
// it through the interface.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ManualMeter } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingHarness(self, ManualMeter);
});
