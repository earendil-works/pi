// One machine's `Files` as the reader reaches them from a workspace (`Files { workspace, machine }`: a session's panes
// from the session, a picker from its caller's place), held while a part shows them (`useHeld`): loading, unavailable
// (no Use on the machine, or withdrawn), failed, or ready with what the part calls (`FilesAccess`: `Files` gives no
// ticks, so every member is plain, `held.plain`) and, read where the part shows it, the machine's home (`HOME`).

import type { WorkspaceId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { type Hold, type PlainAccess, useHeld } from "@earendil-works/p4/v1/web";
import { Files } from "./contract.ts";

/** What a part calls of a machine's `Files`: its methods, every one plain. */
export type FilesAccess = PlainAccess<typeof Files>;

/** A hold reading no state member: the part calls methods only. */
export const NO_READ = [] as const;

/** A hold reading the machine's home folder (followed: read once with the hold's first answer). */
export const HOME = ["home"] as const;

/**
 * Machine `machine`'s `Files` from `workspace`, held while the caller shows, reading `read` (none, or `HOME`;
 * `undefined` machine: loading).
 */
export function useMachineFiles<const R extends typeof NO_READ | typeof HOME>(
	workspace: WorkspaceId,
	machine: MachineId | undefined,
	read: R,
): Hold<typeof Files, R> {
	return useHeld(Files, machine === undefined ? undefined : { workspace, machine }, read);
}
