// Deleting a session's backup at the target when the session is deleted on this Pi. Another Pi restored from this
// backup keeps the session, and its next upload finds the backup gone and uploads it whole.
// Asked after the commit that removed the workspace, retried with backoff until it succeeds. The session's lane in
// `Uploads` is drained first: an upload begun before the removal ends its write and no later `begin` passes, so nothing
// writes the session's slots after the deletion. A restore takes only what the restored index lists, so a deleted
// session never comes back through it.

import {
	type Context,
	type FacetHost,
	method,
	obj,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	sessionOf,
	type TableItem,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CatchUp } from "./catch-up.ts";
import { backupPlugin } from "./plugin.ts";
import { BackupStore } from "./store.ts";
import { BackupTargets, type BackupTargetType } from "./targets.ts";
import { openOwnersTarget, Uploads } from "./uploads.ts";

/** The deletion of a deleted session's backup, for the backup kind's `workspaceGone`. */
export const Deletions = backupPlugin.local("deletions", {
	version: 1,
	params: {},
	members: {
		/** Deletes workspace `workspace`'s backup if it is a session this Pi backed up (see `deleteBackupOf`). */
		deleted: method(obj({ workspace: WorkspaceId })),
	},
});

/** Serves `Deletions` on `host`. */
export function serveDeletions(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Deletions, (_params, self) => {
		const store = self.get(BackupStore, {});
		const catchUp = self.get(CatchUp, {});
		const uploads = self.get(Uploads, {});
		const targets = self.registry(BackupTargets);
		return {
			deleted: async ({ workspace }, ctx) => {
				// Any gone workspace is asked as a session: only one this Pi backed up has rows here.
				await deleteBackupOf(sessionOf(workspace), { store, catchUp, uploads, targets: targets.value }, ctx);
				return null;
			},
		};
	});
}

/**
 * What deleting a session's backup reads and writes: the backup store, the catch-up, the uploads and the target types.
 */
export type Deleting = {
	readonly store: Reference<typeof BackupStore>;
	readonly catchUp: Reference<typeof CatchUp>;
	readonly uploads: Reference<typeof Uploads>;
	readonly targets: ReadonlyMap<string, TableItem<BackupTargetType>>;
};

/**
 * Deletes session `session`'s backup at the target, then its rows (its state, its count, its catch-up); nothing for one
 * this Pi backed up nothing for. A target that does not open rejects (the rows stay, the caller tries again); with none
 * chosen the rows just go.
 */
export async function deleteBackupOf(
	session: SessionId,
	{ store, catchUp, uploads, targets }: Deleting,
	context: Context,
): Promise<void> {
	// Nothing of the session writes its slots once its lane is drained (see the file's head).
	await uploads.drain({ session }, context);
	// Its row is made when its first upload begins (`track`): none, nothing of it was backed up here (the target is not
	// opened, so a removed project with no sessions never waits for an unplugged drive). Its catch-up row may be there
	// all the same (a session whose worker never got to upload).
	const backedUp = await store.has({ session }, context);
	if (backedUp && store.target.value !== null) {
		const target = await openOwnersTarget(store.target.value, targets, context);
		try {
			await target.deleteSession(session, context);
		} finally {
			await target.close(context);
		}
	}
	await catchUp.forget({ session }, context);
	await store.forget({ session }, context);
}
