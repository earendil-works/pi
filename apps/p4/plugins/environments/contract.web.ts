// The environments plugin's page contract (`@earendil-works/p4/v1/web/environments`, target §14): the machine picker's
// hook for web facets of any plugin: the machines the person is let in on in a workspace, as `Machines { workspace }`
// answers them, held once per page (`useHeld`), by name.

import { foldName, type Static, type WorkspaceId } from "@earendil-works/p4/v1";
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
 * The machines the person is let in on in `workspace`, whole and live, by name (folded, as the server orders names; the
 * machine's id breaking ties): `undefined` while loading, or when the person is not present there.
 */
export function useMachines(workspace: WorkspaceId): readonly Static<typeof MachineRow>[] | undefined {
	const machines = useWatch(useLive(useHeld(Machines, { workspace }))?.machines);
	// Sorted again only when the rows change (a new array per change), each name folded once.
	return useMemo(() => (machines === undefined ? undefined : byName(machines)), [machines]);
}

/** `rows` by folded name, the machine's id breaking ties. */
function byName(rows: readonly Static<typeof MachineRow>[]): Static<typeof MachineRow>[] {
	const keyed = rows.map((row) => ({ folded: foldName(row.name), row }));
	keyed.sort((a, b) => compare(a.folded, b.folded) || compare(a.row.machine, b.row.machine));
	return keyed.map(({ row }) => row);
}

/** -1, 0 or 1 as `a` sorts before, with or after `b`. */
function compare(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}
