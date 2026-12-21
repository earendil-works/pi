// Where an archived workspace would come back (`ArchivedPlace`, target §14), for a caller who knows its id and not its
// place: its parent, the live workspace a restore is asked through. It answers exactly where an archive list at or
// above that parent would show the workspace to the caller (`archived-lists.ts`); one denial for every other case
// (no such workspace, live, inside an archived one, no role once restored), so it is no existence oracle.
//
// Import order: `/v1` is the entry (see `contract.ts`).

import { obj, Server, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { thingsPlugin } from "./plugin.ts";

/**
 * Where archived workspace `workspace` would come back, for a caller an archive list would show it to: its `parent`
 * (where `Workspace.archiveWorkspace` restores it) and its `name`. The frame that denies a holder carries `parent: ""`
 * and `name: ""`: read them only while admitted, never pass them on.
 */
export const ArchivedPlace = thingsPlugin.remote("archived-place", {
	version: 1,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { parent: WorkspaceId, name: str() },
});
