// One machine's `Files` as the reader reaches them from a workspace, held while a part shows them (`useHeld`).
// `Files` gives no ticks, so every member is plain (`held.plain`).

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { type Hold, type PlainAccess, useHeld } from "@earendil-works/pi-roam/v1/web";
import { Files } from "./contract.ts";

/** What a part calls of a machine's `Files`: its methods, every one plain. */
export type FilesAccess = PlainAccess<typeof Files>;

/** A hold reading no state member: the part calls methods only. */
export const NO_READ = [] as const;

/** A hold reading the machine's home folder (followed: read once with the hold's first answer). */
export const HOME = ["home"] as const;

/** A hold reading the machine's home folder and how far the reader may reach on it (`access`, followed). */
export const HOME_ACCESS = ["home", "access"] as const;

/**
 * Machine `machine`'s `Files` from `workspace`, held while the caller shows, reading `read` (none, `HOME` or
 * `HOME_ACCESS`; `undefined` machine: loading).
 */
export function useMachineFiles<const R extends typeof NO_READ | typeof HOME | typeof HOME_ACCESS>(
	workspace: WorkspaceId,
	machine: MachineId | undefined,
	read: R,
): Hold<typeof Files, R> {
	return useHeld(Files, machine === undefined ? undefined : { workspace, machine }, read);
}
