// The machine picker's hook for web facets of any plugin, through `/v1/web` (target §14): the machines the person is
// let in on in a workspace, as `Machines { workspace }` answers them, held once per page (`useHeld`).

import type { Static } from "@earendil-works/p4/v1";
import { useHeld, useLive, useWatch } from "@earendil-works/p4/v1/web";
import { type MachineRow, Machines } from "./contract.ts";

/**
 * The machines the person is let in on in `workspace`, whole and live, in id order (a picker sorts them by name):
 * `undefined` while loading, or when the person is not present there.
 */
export function useMachines(workspace: string): readonly Static<typeof MachineRow>[] | undefined {
	return useWatch(useLive(useHeld(Machines, { workspace }))?.machines);
}
