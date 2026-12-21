// The box machine's server facet (test code): a box is always ready.

import { constant, defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { EditBox } from "./contract.ts";

export default defineFacet((host) => {
	thingServer(host, EditBox, { implement: () => ({ status: constant("ready" as const) }) });
});
