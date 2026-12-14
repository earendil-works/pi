// The environments plugin's page contract (`@earendil-works/p4/v1/web/environments`, target §14): the machine picker's
// hook for web facets of any plugin: the machines the person is let in on in a workspace, as `Machines { workspace }`
// answers them (a list by folded name, then id), held once per page (`useHeld`), with the hold's states.

import type { Static, WorkspaceId } from "@earendil-works/p4/v1";
import { useHeld } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { type MachineRow, Machines } from "./contract.ts";

export {
	MachineSettingsExtras,
	type MachineSettingsPart,
	type MachineSettingsPartProps,
	MachineSettingsParts,
} from "./machine-settings-parts.ts";

/**
 * The machines as `useMachines` answers them: loading, unavailable (`why`: the person is not present there, or the
 * host's refusal), failed (`error`, its words), or ready with the rows by folded name, then id.
 */
export type MachinesHold =
	| { readonly kind: "loading" }
	| { readonly kind: "unavailable"; readonly why: string | undefined }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly rows: readonly Static<typeof MachineRow>[] };

/** The machines the person is let in on in `workspace`, whole and live, by name (see `MachinesHold`). */
export function useMachines(workspace: WorkspaceId): MachinesHold {
	const hold = useHeld(Machines, { workspace }, MACHINES);
	const rows = hold.kind === "ready" ? hold.held.data.machines.rows : undefined;
	const waiting = hold.kind === "ready" ? undefined : hold;
	// One answer per rows value (a new array per change) or per state.
	return useMemo(() => waiting ?? { kind: "ready", rows: rows ?? NO_ROWS }, [waiting, rows]);
}

/** What the hook reads: the machines' rows. */
const MACHINES = ["machines"] as const;

/** No rows (never shown: `rows` is there whenever the hold is ready). */
const NO_ROWS: readonly Static<typeof MachineRow>[] = [];
