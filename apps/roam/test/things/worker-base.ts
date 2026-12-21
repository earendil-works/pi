// What the things plugin's worker facet reads of the base and the harness on a session's worker, for a test's worker
// host with no server: the base's `WorkerRuntime` (its extension for the agents holds the session's `Locate` through
// it: such holds wait, as a worker's do while its link is down), the harness's `HarnessPlugins` (where that extension
// goes) and its `SessionHarness` (the open harness, none here: the `where` section reads what may be made from its
// objects). Loaded beside the things plugin's worker facet.

import { defineFacet, type Host, type PiRoamPrincipal, type PluginFacet } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";

/** The base's and the harness's stand-ins for session `s0` on the host `host` answers. */
export function workerBase(host: () => Host<PiRoamPrincipal>): readonly PluginFacet<PiRoamPrincipal>[] {
	return [
		{
			name: "pi.base",
			facet: defineFacet((h) =>
				// Only `session` and `host` are read on such a host.
				h.serve(WorkerRuntime, { compose: () => ({ session: ids.session("s0"), host: host() }) as WorkerRuntime }),
			),
		},
		{
			name: "pi.harness",
			facet: defineFacet((h) => {
				h.serve(HarnessPlugins, {
					compose: (table) =>
						new Map(table.flatMap((item) => item.value.map((value) => [value.name, { ...item, value }]))),
				});
				h.serve(SessionHarness, { compose: (table) => table[0]?.value });
			}),
		},
	];
}
