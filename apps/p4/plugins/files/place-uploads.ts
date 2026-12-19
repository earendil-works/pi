// A place's uploads folder on a machine (`<machine uploads>/<workspace>`, where `Files.attach` lands a file), for the
// reach of a person with Read (`placeReach`): one object per place and machine, the machine reached once while it is
// held. An admission reads it, so it never fails: a machine out of reach gives no folder, and Read reaches only the
// place's own folders until the object is held again.

import { type Context, type FacetHost, type P4Principal, str, WorkspaceId } from "@earendil-works/p4/v1";
import { MachineId } from "@earendil-works/p4/v1/environments";
import { Things } from "@earendil-works/p4/v1/server";
import { MachineConnections, type MachineHost } from "@earendil-works/p4/v1/server/environments";
import { joined, reached } from "./places.ts";
import { filesPlugin } from "./plugin.ts";

/** A place's uploads folder on a machine, a full path; `""` while it is not known (the machine out of reach). */
export const PlaceUploads = filesPlugin.local("place-uploads", {
	version: 1,
	params: { workspace: WorkspaceId, machine: MachineId },
	members: { folder: str() },
});

/** Serves `PlaceUploads` on `host`. */
export function servePlaceUploads(host: FacetHost<P4Principal>): void {
	host.serve(PlaceUploads, ({ workspace, machine }, self) => {
		const things = self.get(Things, {});
		const keep = self.registry(MachineConnections);
		return {
			folder: self.follow(async (_observer, context) => {
				let folder = "";
				try {
					folder = await uploadsFolderOn(
						await reached(things, keep.value, workspace, machine, context),
						workspace,
						context,
					);
				} catch {
					context.abortSignal?.throwIfAborted();
				}
				return { value: folder, detach: () => {} };
			}),
		};
	});
}

/**
 * Place `workspace`'s uploads folder on `at`: links resolved where it exists, else as the machine joins it (no file is
 * there yet, and the first attach makes it there).
 */
export async function uploadsFolderOn(at: MachineHost, workspace: WorkspaceId, context: Context): Promise<string> {
	const folder = joined(at.uploads, workspace);
	const real = await at.env.canonicalPath(folder, context);
	return real.ok ? real.value : folder;
}
