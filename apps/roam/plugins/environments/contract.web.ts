// The environments plugin's page contract (`@earendil-works/pi-roam/v1/web/environments`): the machine picker's hook
// (`Machines { workspace }` is held once per page, `useHeld`), and what other plugins add to a machine's Settings.

import type { Static, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { plugin, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { type MachineRow, Machines } from "./contract.ts";
import type { MachineSettingsPartProps } from "./machine-settings-parts.ts";
import { environmentsPlugin } from "./plugin.ts";

export {
	type MachineSettingsPart,
	type MachineSettingsPartProps,
	MachineSettingsParts,
} from "./machine-settings-parts.ts";

/** Every part other plugins add to `machine`'s Settings, seen from `workspace`: what a machine kind's Settings part ends with. */
export const MachineSettingsExtras = plugin(environmentsPlugin.name).component<MachineSettingsPartProps>(
	"machine-settings-extras",
);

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
