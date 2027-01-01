// The machine rule for a Radius machine's agents: whether a caller's answers in a workspace give them Work on a Radius
// machine. What `RadiusTargets` admits by, and what the server's channels follow for each agent's ticket.

import type { Caller } from "@earendil-works/pi-roam/v1";
import type { givesTo } from "@earendil-works/pi-roam/v1/server";
import type { MachineRules } from "@earendil-works/pi-roam/v1/server/environments";
import { RadiusMachine, type RadiusMachineId } from "./contract.ts";

/** Whether `answers` (a caller's, by thing) make `machine` a Radius machine `caller` may work on, by the rule `rules`. */
export function works(
	answers: ReturnType<typeof givesTo>["value"],
	machine: RadiusMachineId,
	caller: Caller,
	rules: MachineRules,
): boolean {
	// `machine` may be a caller's text: an inherited property of the answers object is no answer.
	const answer = Object.hasOwn(answers, machine) ? answers[machine] : undefined;
	return answer?.kind === RadiusMachine.name && rules.decideIn({ given: answers, machine, caller }).kind === "use";
}
