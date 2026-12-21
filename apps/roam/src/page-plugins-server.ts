// The server's side of `pi.page-plugins` (`page-plugins.ts`): an owner's page's report of the plugins that failed to
// load there goes into the page's entry of the running hosts' failures (`PluginFailures.pageFailed`), and each failure
// new there (or with other lines) is told once to the server's log, however many pages report it.

import { defineFacet, type Facet, type FailedPlugin, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { PagePlugins } from "./page-plugins.ts";
import type { PluginFailures } from "./plugin-failures.ts";

/** The base's facet serving `PagePlugins` into `failures`, telling `log` each failure new there. */
export function pagePluginsFacet(
	failures: PluginFailures,
	log: (failure: FailedPlugin) => void,
): Facet<PiRoamPrincipal> {
	return defineFacet((host) =>
		host.serve(
			PagePlugins,
			() => ({
				failed: async ({ failed }) => {
					for (const failure of failures.pageFailed(failed)) log(failure);
					return null;
				},
			}),
			{ admit: admitOwner },
		),
	);
}
