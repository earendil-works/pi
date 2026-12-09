// The radius-machines plugin's store (`pi.radius-machines.store`): each Radius machine's own data, one keyed document
// per machine (the key is its id): its Radius server id and its name at Radius when it was made; and each machine's
// last connection problem, in memory (a restart forgets it until the next connection). Read by key, never listed. It
// checks no caller: the kind's hooks write a machine at its make and clear it at its delete, the connector reports
// problems. Server only.

import { type FacetHost, keyed, method, nul, obj, type P4Principal, union } from "@earendil-works/p4/v1";
import { MachineFacts, Problem, RadiusMachineId } from "./contract.ts";
import { radiusMachinesPlugin } from "./plugin.ts";

/** Every Radius machine's data, by its id; absent until made (`at` answers a blank machine). */
const Machines = radiusMachinesPlugin.document("machines", {
	schema: MachineFacts,
	version: 1,
	keyed: true,
	persist: true,
	initial: () => ({ server: "00000000-0000-0000-0000-000000000000", name: "" }),
	// Each write replaces the whole value: only the latest is kept, and a load replays nothing.
	checkpointWhen: () => true,
});

/** Each machine's last connection problem (`null`: its last connection worked), in memory. */
const Problems = radiusMachinesPlugin.document("problems", {
	schema: obj({ problem: union([Problem, nul()]) }),
	version: 1,
	keyed: true,
	initial: () => ({ problem: null }),
});

/** The Radius machines' data and its writes. */
export const RadiusStore = radiusMachinesPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** Machine `key`'s data: `get` answers `undefined` until it is made, `at` a blank machine. */
		machines: keyed(MachineFacts),
		/** Machine `key`'s last connection problem. */
		problems: keyed(obj({ problem: union([Problem, nul()]) })),
		/** Writes machine `thing`'s data. */
		set: method(obj({ thing: RadiusMachineId, machine: MachineFacts })),
		/** Records machine `thing`'s last connection problem (`null`: it worked). */
		report: method(obj({ thing: RadiusMachineId, problem: union([Problem, nul()]) })),
		/** Removes machine `thing`'s data and problem. Safe to repeat. */
		clear: method(obj({ thing: RadiusMachineId })),
	},
});

/** Serves `RadiusStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
	host.serve(RadiusStore, (_params, self) => {
		const machines = self.document(Machines);
		const problems = self.document(Problems);
		return {
			machines,
			problems,
			set: async ({ thing, machine }, ctx) => {
				await machines.change(
					thing,
					(draft) => {
						draft.server = machine.server;
						draft.name = machine.name;
					},
					ctx,
				);
				return null;
			},
			report: async ({ thing, problem }, ctx) => {
				await problems.change(
					thing,
					(draft) => {
						draft.problem = problem;
					},
					ctx,
				);
				return null;
			},
			clear: async ({ thing }, ctx) => {
				await machines.retire(thing, ctx);
				await problems.retire(thing, ctx);
				return null;
			},
		};
	});
}
