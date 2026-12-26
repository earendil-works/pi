// A scratch folder per session in the Pi's cache directory (what can be made again), made at its first use and removed
// once the session is archived or removed: a handler of workspace changes, and at each start a pass removing the
// folders of sessions that went while the plugin was off.

import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import {
	type Ctx,
	contribute,
	defineFacet,
	method,
	obj,
	type PiRoamPrincipal,
	SessionId,
	str,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things, WorkspaceChanges } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { scratchPlugin } from "./plugin.ts";

/** A session's scratch folder, made at its first use. Server code of this plugin only: it checks no caller. */
export const ScratchFolders = scratchPlugin.local("folders", {
	version: 1,
	params: {},
	members: { folder: method(obj({ session: SessionId }), str()) },
});

export default defineFacet((host) => {
	host.serve(ScratchFolders, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		return {
			folder: async ({ session }) => {
				const folder = join(rootOf(runtime.value.cacheDir), session);
				await mkdir(folder, { recursive: true });
				return folder;
			},
		};
	});
	contribute(host, scratchPlugin.id("cleanup"), (self) => {
		const runtime = self.registry(ServerRuntime);
		const remove = (workspace: WorkspaceId) =>
			rm(join(rootOf(runtime.value.cacheDir), workspace), { recursive: true, force: true });
		// Contributed before the pass reads: a session going meanwhile is the handler's.
		self.contribute(WorkspaceChanges, {
			owner: scratchPlugin.name,
			changed: async ({ change, workspaces }) => {
				// Archived can come back: only what is made again goes. A restored session makes its folder at its next use.
				if (change === "restored") return;
				for (const { workspace, kind } of workspaces) if (kind === SessionWorkspace.name) await remove(workspace);
			},
		});
		// Once at each start; a pass that throws runs again after the backoff.
		self.onLive((ctx) => removeGone(rootOf(runtime.value.cacheDir), remove, ctx));
	});
});

/** The plugin's folder in cache directory `cacheDir`: one folder per session, named by its id. */
function rootOf(cacheDir: string): string {
	return join(cacheDir, "acme.scratch");
}

/**
 * Removes the folders in `root` of sessions archived or removed while the plugin was off: one read of all of them
 * (`archivedOf` leaves out an id of no workspace, a removed one).
 */
async function removeGone(
	root: string,
	remove: (workspace: WorkspaceId) => Promise<void>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	await mkdir(root, { recursive: true });
	// The folders this plugin named by their sessions' ids.
	const workspaces = (await readdir(root)) as WorkspaceId[];
	if (workspaces.length === 0) return;
	const standing = await (await ctx.get(Things, {})).archivedOf({ workspaces }, ctx);
	const live = new Set(standing.filter(({ archived }) => !archived).map(({ workspace }) => workspace));
	for (const workspace of workspaces) if (!live.has(workspace)) await remove(workspace);
}
