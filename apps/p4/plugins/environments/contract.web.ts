// The machine picker's hook for web facets of any plugin, through `/v1/web` (target §14): the machines the person is
// let in on in a workspace, as `Machines { workspace }` answers them, held once per page (`useHeld`), by name.

import type { Static, WorkspaceId } from "@earendil-works/p4/v1";
import { compareNames } from "@earendil-works/p4/v1";
import { useHeld, useLive, useWatch } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { type MachineRow, Machines } from "./contract.ts";

export {
	MachineSettingsExtras,
	type MachineSettingsPart,
	type MachineSettingsPartProps,
	MachineSettingsParts,
} from "./machine-settings-parts.ts";

/**
 * The machines the person is let in on in `workspace`, whole and live, by name (`compareNames`: folded, the id
 * breaking ties): `undefined` while loading, or when the person is not present there.
 */
export function useMachines(workspace: WorkspaceId): readonly Static<typeof MachineRow>[] | undefined {
	const machines = useWatch(useLive(useHeld(Machines, { workspace }))?.machines);
	// Sorted again only when the rows change (a new array per change).
	return useMemo(() => (machines === undefined ? undefined : [...machines].sort(compareNames)), [machines]);
}
