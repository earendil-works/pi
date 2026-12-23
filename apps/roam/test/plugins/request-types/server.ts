// Registers the test's request types with the things server.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveRequestTypes } from "@earendil-works/pi-roam/v1/server";
import { REQUEST_TYPES } from "./contract.ts";

export default defineFacet((_host, self) => serveRequestTypes(self, REQUEST_TYPES));
