// A deleted session's backup goes too (Cristina, f3a873224): deleting a session on this Pi deletes its backup at the
// target, while another Pi that has the session (restored from this backup) keeps it, and its next upload backs it up
// anew (its uploader finds the backup gone and uploads it whole). A session is a workspace with its id, so the things
// layer tells of a deleted one as of any removed workspace: the backup kind's `workspaceGone` (`server.ts`) asks
// `Deletions`, after the commit that removed it, tried again with backoff until it succeeds. A workspace this Pi backed
// up nothing for changes nothing (no target opened). First the session's lane in `Uploads` is drained (`uploads.ts`):
// an upload that began before the removal (its `begin` past the World's check) ends its write, aborted or published,
// and no later `begin` passes, so nothing writes the session's slots after the deletion; deleting a workspace with
// sessions in it tells of each. With no target chosen, the rows just go (no backup to reach); a target that does not
// open throws, and the things layer tries again. A restore takes only what the restored index lists, so a deleted
// session never comes back through it.

import {
	type Context,
	type FacetHost,
	method,
	obj,
	type P4Principal,
	type Reference,
	type SessionId,
	sessionOf,
	type TableItem,
	WorkspaceId,
} from "@earendil-works/p4/v1";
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
export function serveDeletions(host: FacetHost<P4Principal>): void {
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
