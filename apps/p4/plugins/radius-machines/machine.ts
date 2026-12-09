// The Radius machine kind on the server (`thingServer`): its object over the store (the machine and the last connection
// problem, live, under Edit; `status` the keeper's), and its hooks. A make is an owner's (the connection uses the
// owner's Radius sign-in) and names one of the owner's machines Radius lists now, whose name it keeps; `deleted` drops
// the connection (`machineGone`), every ticket and channel of the machine (`RadiusChannels.forget`) and the data. The machine stays enrolled at Radius: removing it
// there is `RadiusMachines.remove`.

import { type Ctx, type FacetHost, forbidden, invalid, type P4Principal, type PersonId } from "@earendil-works/p4/v1";
import { callerKey, machineGone, machineStatus, OwnerAccess, thingServer } from "@earendil-works/p4/v1/server";
import { RadiusMachine } from "./contract.ts";
import { RadiusChannels } from "./machine-channels.ts";
import { RadiusApi } from "./machines.ts";
import { messages } from "./messages.ts";
import { RadiusStore } from "./store.ts";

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
		making: async ({ thing, input, by }, ctx) => {
			if (by.kind === "person") await ownerOnly(by.person, ctx);
			const api = await ctx.get(RadiusApi, {});
			const listed = (await api.list(ctx)).find((one) => one.server === input.server);
			if (listed === undefined) {
				throw invalid("args", `radius-machines: ${input.server} is no machine of the owner's at Radius`, {
					message: messages.message("notListed"),
				});
			}
			const store = await ctx.get(RadiusStore, {});
			await store.set({ thing, machine: { server: input.server, name: listed.name ?? input.server } }, ctx);
		},
		deleted: async (thing, ctx) => {
			await machineGone(thing, ctx);
			await (await ctx.get(RadiusChannels, {})).forget({ machine: thing }, ctx);
			await (await ctx.get(RadiusStore, {})).clear({ thing }, ctx);
		},
	});
}

/** Refuses `person` unless they are an owner. */
async function ownerOnly(person: PersonId, ctx: Ctx<P4Principal>): Promise<void> {
	// A caller key reads the person's id alone (the name is no part of it).
	const access = await ctx.get(OwnerAccess, { callerKey: callerKey({ kind: "person", person, name: "" }) });
	if (access.owner.value) return;
	throw forbidden("radius-machines: only an owner may add Radius machines", {
		message: messages.message("ownerOnly"),
	});
}
