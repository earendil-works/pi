// The owner's machines at Radius for a machine's Settings (`RadiusMachines`, `admitOwner`): the sync's listing, live,
// as a list read whole and its state; remove, through the plugin's own way to Radius's API (`RadiusApi`); a removal
// wakes the sync, which then lists the machines at once (a removed machine's thing goes).

import type { FacetHost, P4Principal } from "@earendil-works/p4/v1";
import { admitOwner } from "@earendil-works/p4/v1/server";
import { RadiusMachines } from "./own.ts";
import { RadiusApi } from "./radius-api.ts";
import { RadiusSync } from "./sync.ts";

/** Serves `RadiusMachines` on `host`. */
export function serveMachines(host: FacetHost<P4Principal>): void {
	host.serve(
		RadiusMachines,
		(_params, _principal, _admitted, self) => {
			const api = self.get(RadiusApi, {});
			const sync = self.get(RadiusSync, {});
			return {
				listing: sync.listing,
				// Read whole: the owner's machines at Radius are few, and every one is shown.
				machines: self.list("machines", sync.rows).value,
				remove: async (args, ctx) => {
					await api.remove(args, ctx);
					await sync.wake({}, ctx);
					return null;
				},
			};
		},
		{ admit: admitOwner },
	);
}
