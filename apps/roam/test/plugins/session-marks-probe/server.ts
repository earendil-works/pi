// The session marks probe's server facet: its Selection registered (`views.ts`).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveSelections } from "@earendil-works/pi-roam/v1/server";
import { AllSessions } from "./views.ts";

export default defineFacet((host) => serveSelections(host, [AllSessions]));
