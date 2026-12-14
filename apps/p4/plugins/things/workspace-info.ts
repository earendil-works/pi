// A workspace's info as the things plugin's parts name places with it (target §8): its `Workspace` held while the part
// is mounted, read for `info` alone.

import type { Workspace, WorkspaceId } from "@earendil-works/p4/v1";
import { useWorkspace, type ValueOf } from "@earendil-works/p4/v1/web";

/** A workspace's info (`Workspace.info`). */
export type Info = ValueOf<typeof Workspace, "info">;

/** What a part reads of a workspace to name it. */
export const INFO = ["info"] as const;

/** `workspace`'s info (none: nothing held), `undefined` while it loads and where it can't be read. */
export function useWorkspaceInfo(workspace: WorkspaceId | null | undefined): Info | undefined {
	const hold = useWorkspace(workspace ?? undefined, INFO);
	return hold.kind === "ready" ? hold.held.data.info : undefined;
}
