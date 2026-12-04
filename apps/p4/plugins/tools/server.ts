// The tools plugin on the server: the coding tools kind registered with the things layer (`thingServer`, target §4),
// which reads its things data from this registration. A thing of it has no members and keeps no data, so there is
// nothing to implement and no hook; the plugin makes no thing itself (no `one`): the coding app's Coding does.

import { defineFacet } from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { CodingToolsKind } from "./contract.ts";

export default defineFacet((host) => {
	thingServer(host, CodingToolsKind, { implement: () => ({}) });
});
