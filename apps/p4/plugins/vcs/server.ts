// The version control plugin on the server: the backends' registry, the comments' store and `Vcs`.

import { collectedByKey, defineFacet } from "@earendil-works/p4/v1";
import { type VcsBackend, VcsBackends } from "./contract.server.ts";
import { serveStore } from "./store.ts";
import { serveVcs } from "./vcs-object.ts";

export default defineFacet((host) => {
	host.serve(VcsBackends, {
		compose: (table, { report }) => collectedByKey<VcsBackend>(table, (backend) => backend.name, report),
	});
	serveStore(host);
	serveVcs(host);
});
