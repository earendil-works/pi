// `Machines { workspace }` on the server (target §14): the machine picker's projection. One derive over what the
// workspace gives the caller and what it gives the Agents party (`givesTo`, the World's per-(workspace, caller)
// answers, shared with every admission there): every thing the caller is let in on there whose kind implements
// `environments.machine` (an uninstalled kind implements nothing, so its things drop out), with the machine rule's
// answer for the caller and whether the agents may work there. Whole (a workspace has a few machines), in id order:
// `useMachines` sorts by name. No query of its own: a pass per change of either answer map (Chord diffs the derive's
// value, so a change no row shows, a tick on a notebook, sends nothing).

import {
	type Admission,
	type AdmitSelf,
	allow,
	deny,
	type FacetHost,
	type P4Principal,
	type Watchable,
} from "@earendil-works/p4/v1";
import { AGENTS, callerOfPrincipal, givesTo } from "@earendil-works/p4/v1/server";
import { type MachineAnswer, machineAvailable } from "./contract.server.ts";
import { Machines, MachineV1 } from "./contract.ts";
import { messages } from "./messages.ts";

/** Serves `Machines` on `host`: for a person or an agent present in the workspace. */
export function serveMachines(host: FacetHost<P4Principal>): void {
	host.serve(
		Machines,
		({ workspace }, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const mine = givesTo(self, workspace, caller);
			const agents = givesTo(self, workspace, AGENTS);
			return {
				machines: self.derive([mine, agents], ([mine, agents]) =>
					Object.entries(mine)
						.filter(([, answer]) => answer.implements === MachineV1.name)
						.map(([id, answer]) => ({
							id,
							name: answer.name,
							usable: machineAvailable(caller, answer),
							agentsWork: worksThere(agents[id]),
						}))
						.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
				),
			};
		},
		{ admit: admitPresent },
	);
}

/** Whether the Agents party's answer on a machine gives Work. */
function worksThere(answer: MachineAnswer): boolean {
	return answer?.ticks.includes("work") === true;
}

/** The denial of a caller not present in the workspace (or the server, which is no party there). */
const NOT_HERE: Admission<never> = deny("environments: not present in this workspace", messages.message("notHere"));

/** A present caller's admission: one value, so an unchanged one re-admits nobody. */
const PRESENT: Admission<Record<string, never>> = allow({});

/**
 * `Machines`' admission: a person or an agent present in the workspace (a row of its own in the answers, live; `workspace`
 * is the caller's text, so an inherited property of the answers object is no row).
 */
function admitPresent(
	{ workspace }: { readonly workspace: string },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const caller = callerOfPrincipal(principal);
	const answers = givesTo(self, workspace, caller);
	return self.derive([answers], ([answers]) => (Object.hasOwn(answers, workspace) ? PRESENT : NOT_HERE));
}
