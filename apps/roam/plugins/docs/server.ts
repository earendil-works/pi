// The docs plugin on the server: `Docs`, Pi Roam's docs and its plugins' for any session's agents (`docs-found.ts`),
// read at each call over the last judged discovery's rows. A read or an outline takes the rows alone: one doc by its
// name, nothing of the Plugins page's state. A list reads that state once, by the control plugin's one rule
// (`entryState`) over the plugins view's marks, failures, applied folders, owed changes and switch projection as they
// are now. Paths on This device go only to a session whose agents hold Work there, asked at each call. The docs tools
// kind's switches are the harness's (`serveToolSwitches`).

import {
	allow,
	type Context,
	constant,
	defineFacet,
	deny,
	type FollowAttach,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { agentsHoldWork, entryState } from "@earendil-works/pi-roam/v1/server/control";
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
				list: async ({ prefix }, ctx) =>
					listDocs(await foundNow(runtime.value, ctx), prefix, await agentsHoldWork(session, ctx), ctx),
				read: async (args, ctx) =>
					readDoc(runtime.value.plugins.rows(), args, await agentsHoldWork(session, ctx), ctx),
				// Headings only: no paths, so no Work check.
				outline: async (args, ctx) => outlineDoc(runtime.value.plugins.rows(), args, ctx),
			};
		},
		{ admit: workerOnly },
	);
});

/** The rows with each chosen row's state, by the Plugins page's rule over the plugins view's values now. */
async function foundNow(runtime: ServerRuntime, context: Context): Promise<FoundPlugins> {
	const view = runtime.plugins;
	const [marks, failures, applied, owed, projection] = await Promise.all([
		now(view.marks, context),
		now(view.failures, context),
		now(view.applied, context),
		now(view.owed, context),
		now(view.projection, context),
	]);
	const inputs = { marks, failures, applied, owed, projection };
	return { rows: view.rows(), stateOf: (row) => entryState(row, inputs) };
}

/** The value `attach` follows now, read once and let go. */
async function now<T>(attach: FollowAttach<T>, context: Context): Promise<T> {
	const attached = await attach({ advance: () => {}, end: () => {} }, context);
	attached?.detach();
	// A base view always attaches with its value.
	return attached!.value;
}

/** Admits a session's worker with its session; anyone else is denied: the docs tools are the agents'. */
function workerOnly(_params: object, principal: PiRoamPrincipal) {
	return constant(
		principal.kind === "worker" ? allow({ session: principal.session }) : deny("docs: a session's agents only"),
	);
}
