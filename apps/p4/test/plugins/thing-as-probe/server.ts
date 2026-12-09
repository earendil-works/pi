// The probe's server facet: the gauge's owner (its history to version 2), and the box, whose reading names it.

import { constant, defineFacet } from "@earendil-works/p4/v1";
import { thingInterface, thingServer } from "@earendil-works/p4/v1/server";
import { Box } from "./contract.ts";
import { GaugeV2 } from "./crate/interface.ts";

export default defineFacet((host) => {
	thingInterface(host, GaugeV2);
	thingServer(host, Box, {
		implement: ({ thing }) => ({ reading: constant(`box ${thing}`), unit: constant("kg") }),
	});
});
