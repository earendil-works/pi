// What a machine's answer at a place lets its caller do (`MachineAccess`), by whose rung read it: one rule for
// `MachineRules.decide` (a caller) and the machine list's rows (`machines.ts`, by the audience the list is for).

import type { Audience } from "@earendil-works/pi-roam/v1";
import type { MachineAccess } from "./contract.ts";

/**
 * The access `ticks` (a caller's ticks on a machine at a place; `undefined`: no answer) give a party of `audience`: an
 * agent `use` with Work; a person `use` with Use, `read` with Read; else `none`.
 */
export function accessOfTicks(audience: Audience, ticks: readonly string[] | undefined): MachineAccess {
	if (audience === "agents") return ticks?.includes("work") === true ? "use" : "none";
	if (ticks?.includes("use") === true) return "use";
	return ticks?.includes("read") === true ? "read" : "none";
}
