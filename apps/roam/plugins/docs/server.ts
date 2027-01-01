// The docs plugin on the server: `Docs`, Pi Roam's docs and its plugins' for any session's agents (`docs-found.ts`),
// read at each call over the last judged discovery's rows. A read or an outline takes the rows alone: one doc by its
// name, nothing of the Plugins page's state. A list reads that state once, by the control plugin's one rule
// (`PluginFacts.states`). Paths on This device go only to a session whose agents hold Work there, asked at each call.
// The docs tools kind's switches are the harness's (`serveToolSwitches`).

import { allow, constant, defineFacet, deny, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { PluginFacts } from "@earendil-works/pi-roam/v1/server/control";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { DOCS_SWITCHES, DocsToolsKind } from "./contract.ts";
import { type FoundPlugins, listDocs, outlineDoc, readDoc } from "./docs-found.ts";
import { Docs } from "./own.ts";
import { docsPlugin } from "./plugin.ts";

/** The docs tools' switches, a value per thing (`switchesValue`). */
const DocsSwitches = docsPlugin.thingValue(DocsToolsKind, "switches", switchesValue(DOCS_SWITCHES));

export default defineFacet((host) => {
	serveToolSwitches(host, DocsToolsKind, DOCS_SWITCHES, DocsSwitches);
	host.serve(
		Docs,
		(_params, _principal, { session }, self) => {
			const runtime = self.registry(ServerRuntime);
			return {
				list: async ({ prefix }, ctx) => {
					const facts = await ctx.registry(PluginFacts);
					const stateOf = await facts.value.states(ctx);
					const found: FoundPlugins = { rows: runtime.value.plugins.rows(), stateOf };
					return listDocs(found, prefix, await facts.value.agentsHoldWork(session, ctx), ctx);
				},
				read: async (args, ctx) => {
					const facts = await ctx.registry(PluginFacts);
					return readDoc(runtime.value.plugins.rows(), args, await facts.value.agentsHoldWork(session, ctx), ctx);
				},
				// Headings only: no paths, so no Work check.
				outline: async (args, ctx) => outlineDoc(runtime.value.plugins.rows(), args, ctx),
			};
		},
		{ admit: workerOnly },
	);
});

/** Admits a session's worker with its session; anyone else is denied: the docs tools are the agents'. */
function workerOnly(_params: object, principal: PiRoamPrincipal) {
	return constant(
		principal.kind === "worker" ? allow({ session: principal.session }) : deny("docs: a session's agents only"),
	);
}
