// The docs plugin on the server: `Docs`, Pi Roam's docs and its plugins' for any session's agents (`docs-found.ts`),
// read at each call. Paths on This device go only to a session whose agents hold Work there, asked at each call.

import { allow, constant, defineFacet, deny, type P4Principal } from "@earendil-works/p4/v1";
import { agentsHoldWork } from "@earendil-works/p4/v1/server/control";
import { listDocs, outlineDoc, readDoc } from "./docs-found.ts";
import { Docs } from "./own.ts";

export default defineFacet((host) => {
	host.serve(
		Docs,
		(_params, _principal, { session }) => ({
			list: async (_args, ctx) => listDocs(await agentsHoldWork(session, ctx), ctx),
			read: async (args, ctx) => readDoc(args, await agentsHoldWork(session, ctx), ctx),
			// Headings only: no paths, so no Work check.
			outline: async (args, ctx) => outlineDoc(args, ctx),
		}),
		{ admit: workerOnly },
	);
});

/** Admits a session's worker with its session; anyone else is denied: the docs tools are the agents'. */
function workerOnly(_params: object, principal: P4Principal) {
	return constant(
		principal.kind === "worker" ? allow({ session: principal.session }) : deny("docs: a session's agents only"),
	);
}
