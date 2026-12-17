// The debug plugin's worker facet: `SessionDebug`, the session's Durable read for the Session Info pane.

import { defineFacet } from "@earendil-works/p4/v1";
import { serveSessionDebug } from "./session-debug.ts";

export default defineFacet((host) => {
	serveSessionDebug(host);
});
