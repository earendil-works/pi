// The things plugin on a session's worker: its extension, installed in every conversation: `things`, `workspaces` and
// where the session is (`agent-tools.ts`), with the agents' `open`, `rename` and `remove` tools.

import { defineFacet } from "@earendil-works/p4/v1";
import { serveAgentTools } from "./agent-tools.ts";

export default defineFacet((host) => {
	serveAgentTools(host);
});
