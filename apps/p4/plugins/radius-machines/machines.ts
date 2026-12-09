// The owner's machines at Radius on the server: `RadiusApi`, the plugin's own way to Radius's API with the owner's
// access (`RadiusAccess`, read at each call; a make checks its machine here), and `RadiusMachines`, the same for owners'
// pages (`admitOwner`).

import { arr, type FacetHost, method, nul, obj, opt, type P4Principal, str } from "@earendil-works/p4/v1";
import { admitOwner, RadiusAccess } from "@earendil-works/p4/v1/server";
import { Enrollment, ListedMachine, RadiusMachines, RadiusServerId } from "./contract.ts";
import { radiusMachinesPlugin } from "./plugin.ts";
import { enrollMachine, listMachines, removeMachine } from "./radius-api.ts";

/** Radius's API with the owner's access, for the plugin's own server code (see `RadiusMachines`). */
export const RadiusApi = radiusMachinesPlugin.local("api", {
	version: 1,
	params: {},
	members: {
		list: method(undefined, arr(ListedMachine)),
		enroll: method(obj({ name: opt(str()) }), Enrollment),
		remove: method(obj({ server: RadiusServerId }), nul()),
	},
});

/** Serves `RadiusApi` and `RadiusMachines` on `host`. */
export function serveMachines(host: FacetHost<P4Principal>): void {
	host.serve(RadiusApi, (_params, self) => {
		const access = self.registry(RadiusAccess);
		return {
			list: (ctx) => listMachines(access.value, ctx),
			enroll: ({ name }, ctx) => enrollMachine(access.value, name, ctx),
			remove: async ({ server }, ctx) => {
				await removeMachine(access.value, server, ctx);
				return null;
			},
		};
	});
	host.serve(
		RadiusMachines,
		(_params, _principal, _admitted, self) => {
			const api = self.get(RadiusApi, {});
			return {
				list: (ctx) => api.list(ctx),
				enroll: (args, ctx) => api.enroll(args, ctx),
				remove: (args, ctx) => api.remove(args, ctx),
			};
		},
		{ admit: admitOwner },
	);
}
