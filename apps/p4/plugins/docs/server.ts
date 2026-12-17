// The docs plugin on the server: `Docs`, Pi Roam's docs and its plugins' for any session's agents (`docs-found.ts`),
// read at each call over the last judged discovery's rows. Each plugin's state is the Plugins page's, by the control
// plugin's one rule (`entryState`) over the plugins view's marks, failures, applied folders, owed changes and switch
// projection (off, off but not removed yet, on but not delivered yet), followed while the object is held. Paths on This device go only to a session whose agents hold Work there, asked at each call.

import { allow, constant, defineFacet, deny, type P4Principal } from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { agentsHoldWork, entryState } from "@earendil-works/p4/v1/server/control";
import { type FoundPlugins, listDocs, outlineDoc, readDoc } from "./docs-found.ts";
import { Docs } from "./own.ts";

export default defineFacet((host) => {
	host.serve(
		Docs,
		(_params, _principal, { session }, self) => {
			const runtime = self.registry(ServerRuntime);
			const marks = self.follow((observer, ctx) => runtime.value.plugins.marks(observer, ctx));
			const failures = self.follow((observer, ctx) => runtime.value.plugins.failures(observer, ctx));
			const applied = self.follow((observer, ctx) => runtime.value.plugins.applied(observer, ctx));
			const owed = self.follow((observer, ctx) => runtime.value.plugins.owed(observer, ctx));
			const projection = self.follow((observer, ctx) => runtime.value.plugins.projection(observer, ctx));
			const plugins = (): FoundPlugins => {
				const inputs = {
					marks: marks.value,
					failures: failures.value,
					applied: applied.value,
					owed: owed.value,
					projection: projection.value,
				};
				return { rows: runtime.value.plugins.rows(), stateOf: (row) => entryState(row, inputs) };
			};
			return {
				list: async ({ prefix }, ctx) => listDocs(plugins(), prefix, await agentsHoldWork(session, ctx), ctx),
				read: async (args, ctx) => readDoc(plugins(), args, await agentsHoldWork(session, ctx), ctx),
				// Headings only: no paths, so no Work check.
				outline: async (args, ctx) => outlineDoc(plugins(), args, ctx),
			};
		},
		{ admit: workerOnly },
	);
});

/** Admits a session's worker with its session; anyone else is denied: the docs tools are the agents'. */
function workerOnly(_params: object, principal: P4Principal) {
	return constant(
		principal.kind === "worker" ? allow({ session: principal.session }) : deny("docs: a session's agents only"),
	);
}
