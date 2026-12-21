// The places test plugin's page facet (`src/api/v1/testing/places/web.tsx`: a place's title, icon, make form and what
// "+ New" recommends in one), under its plugin's name, for a plugin's page stand-ins whose sheets offer places as a
// Pi's page offers them (`facets: [PLACES_PAGE]`).

import type { PiRoamPrincipal, PluginFacet } from "@earendil-works/pi-roam/v1";
import placesWeb from "../src/api/v1/testing/places/web.tsx";

/** The places test plugin's page facet, named as the plugin is (`pi.test-places`). */
export const PLACES_PAGE: PluginFacet<PiRoamPrincipal> = { name: "pi.test-places", facet: placesWeb };
