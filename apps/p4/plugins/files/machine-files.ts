// One machine's `Files` as the reader reaches them from a workspace (`Files { workspace, machine }`: a session's panes
// from the session, a picker from its caller's place), held while a part shows them (`useHeld`): loading, unavailable (no Use on the machine, or withdrawn), failed, or ready with what
// the part calls (`FilesAccess`: `Files` gives no ticks, so every member is plain, `held.plain`).

import type { WorkspaceId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { type Hold, type PlainAccess, useHeld } from "@earendil-works/p4/v1/web";
import { Files } from "./contract.ts";

/** What a part calls of a machine's `Files`: its methods, every one plain. */
export type FilesAccess = PlainAccess<typeof Files>;

/** A hold reading no state member: `Files` has none. */
const NO_READ = [] as const;

/** Machine `machine`'s `Files` from `workspace`, held while the caller shows (`undefined`: loading). */
export function useMachineFiles(workspace: WorkspaceId, machine: MachineId | undefined): Hold<typeof Files> {
	return useHeld(Files, machine === undefined ? undefined : { workspace, machine }, NO_READ);
}
