// The version control plugin on the server: the backends' registry, the comments' store and `Vcs`.

import { collectedByKey, defineFacet } from "@earendil-works/p4/v1";
import { serveToolSwitches } from "@earendil-works/p4/v1/server/harness";
import { type VcsBackend, VcsBackends } from "./contract.server.ts";
import { REVIEW_SWITCHES, ReviewToolsKind } from "./contract.ts";
import { serveStore } from "./store.ts";
import { serveVcs } from "./vcs-object.ts";

// The review tools kind's switches are the harness's (`serveToolSwitches`).
export default defineFacet((host) => {
	serveToolSwitches(host, ReviewToolsKind, REVIEW_SWITCHES);
	host.serve(VcsBackends, {
		compose: (table, { report }) => collectedByKey<VcsBackend>(table, (backend) => backend.name, report),
	});
	serveStore(host);
	serveVcs(host);
});
