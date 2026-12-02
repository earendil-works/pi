// The lists probe's server facet: its World view and its two workspace kinds registered (`views.ts`).

import { defineFacet } from "@earendil-works/p4/v1";
import { serveWorldViews, workspaceServer } from "@earendil-works/p4/v1/server";
import { Alpha, Beta, Recent } from "./views.ts";

export default defineFacet((host) => {
	serveWorldViews(host, [Recent]);
	workspaceServer(host, Alpha, {});
	workspaceServer(host, Beta, {});
});
