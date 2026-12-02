// The lists probe's server facet: its World view registered (`views.ts`).

import { defineFacet } from "@earendil-works/p4/v1";
import { serveWorldViews } from "@earendil-works/p4/v1/server";
import { Recent } from "./views.ts";

export default defineFacet((host) => serveWorldViews(host, [Recent]));
