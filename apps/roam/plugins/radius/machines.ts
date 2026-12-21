// The owner's machines at Radius for a machine's Settings (`RadiusMachines`, `admitOwner`): the sync's listing, live,
// and removal. A removal wakes the sync, which lists at once, so a removed machine's thing goes.

import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { RadiusMachines } from "./own.ts";
import { RadiusApi } from "./radius-api.ts";
import { RadiusSync } from "./sync.ts";

/** Serves `RadiusMachines` on `host`. */
export function serveMachines(host: FacetHost<PiRoamPrincipal>): void {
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
