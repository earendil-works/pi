// The crate plugin's server facet: a crate's reading names it.

import { constant, defineFacet } from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { Crate } from "./contract.ts";

export default defineFacet((host) => {
	thingServer(host, Crate, { implement: ({ thing }) => ({ reading: constant(`crate ${thing}`) }) });
});
