// The identity plugin on the server: `Docs`, Pi Roam's docs and its plugins' for any session's agents
// (`docs-found.ts`), over the plugins the base's last discovery found (`ServerRuntime`'s plugins view), read at each
// call.

import {
	type Admission,
	allow,
	type Context,
	constant,
	defineFacet,
	deny,
	type PluginRow,
} from "@earendil-works/p4/v1";
import { type PluginsView, ServerRuntime } from "@earendil-works/p4/v1/server";
import { listDocs, readDoc } from "./docs-found.ts";
import { Docs, type PluginRoots } from "./own.ts";

/** A session's worker's admission: one value, so an unchanged one re-admits nobody. */
const ADMITTED: Admission<Record<string, never>> = allow({});

/** The denial of anyone but a session's worker: the docs are for agents. */
const NOT_A_WORKER: Admission<never> = deny("identity: a session's agents only");

export default defineFacet((host) => {
	host.serve(
		Docs,
		(_params, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			return {
				list: async (_args, ctx) => listDocs(await pluginRows(runtime.value.plugins, ctx), rootsOf(runtime.value)),
				read: async ({ doc }, ctx) => readDoc(await pluginRows(runtime.value.plugins, ctx), doc),
			};
		},
		{ admit: (_params, principal) => constant(principal.kind === "worker" ? ADMITTED : NOT_A_WORKER) },
	);
});

/** Where plugins live: the base's roots, the built-in one first and the owner's last (none: empty, `testPlugin`'s). */
function rootsOf({ pluginRoots }: ServerRuntime): PluginRoots {
	return { builtIn: pluginRoots[0] ?? "", own: pluginRoots.at(-1) ?? "" };
}

/** An observer of the discovery that keeps nothing: one read needs only the attachment's value. */
const IGNORED = { advance: () => {}, end: () => {} };

/** The plugins the last discovery found: its rows read once, then let go. */
async function pluginRows(plugins: PluginsView, context: Context): Promise<readonly PluginRow[]> {
	const attached = await plugins.discovery(IGNORED, context);
	if (attached === undefined) return [];
	attached.detach();
	return attached.value.plugins;
}
