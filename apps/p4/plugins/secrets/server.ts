// The secrets plugin's server facet: the registry of installed key custodians.

import { defineFacet } from "@earendil-works/p4/v1";
import { serveVaultBackends } from "./vault-backends.ts";

export default defineFacet((host) => {
	serveVaultBackends(host);
});
