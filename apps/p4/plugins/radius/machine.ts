// The Radius machine kind on the server (`thingServer`): its object over the store (the machine and the last connection
// problem, live, under Edit; `status` the keeper's), and its hooks. Only the sync makes one (the kind has no make):
// `making` keeps the machine's Radius id; `made` (after the commit, rerun after a crash) tells the sync which thing it
// is, so its entry stands once the thing does; `deleted` drops the connection
// (`machineGone`), every ticket and channel of the machine (`RadiusChannels.forget`), tells the sync (a thing deleted
// by hand isn't made again) and drops the data. The machine stays enrolled at Radius: removing it there is
// `RadiusMachines.remove`.

import type { FacetHost, P4Principal } from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { machineGone, machineStatus } from "@earendil-works/p4/v1/server/environments";
import { RadiusMachine } from "./contract.ts";
import { RadiusChannels } from "./machine-channels.ts";
import { RadiusStore } from "./store.ts";
import { RadiusSync } from "./sync.ts";

/** Serves the Radius machine kind on `host`. */
export function serveMachine(host: FacetHost<P4Principal>): void {
	thingServer(host, RadiusMachine, {
		implement: ({ thing, self }) => {
			const store = self.get(RadiusStore, {});
			// Pinned for this object: loaded before it goes live, kept while it lives.
			const machine = store.machines.at(thing);
			const problem = store.problems.at(thing);
			return {
				status: machineStatus(self, thing),
				machine: () => machine,
				problem: () => self.derive([problem], ([last]) => last.problem),
			};
		},
		making: async ({ thing, input }, ctx) => {
			await (await ctx.get(RadiusStore, {})).set({ thing, machine: { server: input.server } }, ctx);
		},
		made: async ({ thing, input }, ctx) => {
			await (await ctx.get(RadiusSync, {})).made({ thing, input }, ctx);
		},
		deleted: async (thing, ctx) => {
			await machineGone(thing, ctx);
			await (await ctx.get(RadiusChannels, {})).forget({ machine: thing }, ctx);
			const store = await ctx.get(RadiusStore, {});
			const facts = await store.machines.get(thing, ctx);
			if (facts !== undefined) await (await ctx.get(RadiusSync, {})).gone({ thing, server: facts.server }, ctx);
			await store.clear({ thing }, ctx);
		},
	});
}
