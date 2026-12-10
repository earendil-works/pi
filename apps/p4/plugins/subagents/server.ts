// The subagents plugin on the server: the subagent tools kind registered with the things layer (`thingServer`, target
// §4). It keeps no data: a thing of it says only whether the agents below get the `subagent` tool (its Use).

import { defineFacet } from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { SubagentToolsKind } from "./contract.ts";

export default defineFacet((host) => {
	thingServer(host, SubagentToolsKind, { implement: () => ({}) });
});
