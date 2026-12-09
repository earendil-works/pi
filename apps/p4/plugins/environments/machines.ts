// `Machines { workspace }` on the server (target §14): the machine picker's projection. One derive over what the
// workspace gives the caller and what it gives a new session's own agents (`NEW_AGENTS`) (`givesTo`, the World's
// per-(workspace, caller) answers, shared with every admission there): every thing the caller is let in on there whose
// kind implements `pi.environments.machine` (an uninstalled kind implements nothing, so its things drop out), with the
// machine rule's answer for the caller and whether the agents may work there. Whole (a workspace has a few machines),
// in id order: `useMachines` sorts by name; each with its status as the keeper last saw it (a new value at each
// change). No query of its own: a pass per change of either answer map (Chord diffs the derive's value, so a change no
// row shows, a tick on a notebook, sends nothing).

import {
	type Admission,
	type AdmitSelf,
	allow,
	deny,
	type FacetHost,
	idOf,
	type P4Principal,
	type ThingId,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { callerOfPrincipal, givesTo, NEW_AGENTS } from "@earendil-works/p4/v1/server";
import { type MachineAnswer, MachineConnections, machineAvailable } from "./contract.server.ts";
import { Machines, MachineV1 } from "./contract.ts";
import { messages } from "./messages.ts";

/** Serves `Machines` on `host`: for a person or an agent present in the workspace. */
export function serveMachines(host: FacetHost<P4Principal>): void {
	host.serve(
		Machines,
		({ workspace }, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const mine = givesTo(self, workspace, caller);
			const agents = givesTo(self, workspace, NEW_AGENTS);
			const keep = self.registry(MachineConnections);
			return {
				machines: self.derive([mine, agents, keep], ([mine, agents, keep]) =>
					Object.entries(mine)
						.flatMap(([thing, answer]) => {
							// The answers are keyed by thing id: `Object.entries` gives the key as text.
							const { kind, implements: face } = answer;
							const machine = idOf(MachineV1, { thing: thing as ThingId, kind, implements: face });
							if (machine === undefined) return [];
							const usable = machineAvailable(caller, answer);
							const agentsWork = worksThere(agents[machine]);
							return [{ machine, name: answer.name, usable, agentsWork, status: keep.status(machine) }];
						})
						.sort((a, b) => (a.machine < b.machine ? -1 : a.machine > b.machine ? 1 : 0)),
				),
			};
		},
		{ admit: admitPresent },
	);
}

/** Whether a new session's own agents' answer on a machine gives Work. */
function worksThere(answer: MachineAnswer): boolean {
	return answer?.ticks.includes("work") === true;
}

/** The denial of a caller not present in the workspace (or the server, which is no party there). */
const NOT_HERE: Admission<never> = deny("environments: not present in this workspace", messages.message("notHere"));

/** A present caller's admission: one value, so an unchanged one re-admits nobody. */
const PRESENT: Admission<Record<string, never>> = allow({});

/**
 * `Machines`' admission: a person or an agent present in the workspace (a row of its own in the answers, live;
 * `workspace` is the caller's text, so an inherited property of the answers object is no row).
 */
function admitPresent(
	{ workspace }: { readonly workspace: WorkspaceId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const caller = callerOfPrincipal(principal);
	const answers = givesTo(self, workspace, caller);
	return self.derive([answers], ([answers]) => (Object.hasOwn(answers, workspace) ? PRESENT : NOT_HERE));
}
