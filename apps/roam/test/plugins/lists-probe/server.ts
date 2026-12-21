// The lists probe's server facet: its Selections and its workspace kinds registered (`views.ts`).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveSelections, workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { Alpha, Beta, ByPlace, Here, ProbeSession, Recent } from "./views.ts";

export default defineFacet((host) => {
	serveSelections(host, [Here, Recent, ByPlace]);
	workspaceServer(host, Alpha, {});
	workspaceServer(host, Beta, {});
	workspaceServer(host, ProbeSession, {});
});
