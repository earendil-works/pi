// A deleted session's backup goes too (decided 2026-12-03): deleting a session on this Pi deletes its backup at the
// target, while another Pi that has the session (restored from this backup) keeps it, and its next upload backs it up
// anew (its uploader finds the backup gone and uploads it whole). A session is a workspace with its id, so the things
// layer tells of a deleted one as of any removed workspace: `workspaceGone`, after a commit that wrote a `things.gone`
// row with the removal, tried again with backoff and at every start until it succeeds. Backup is no kind, on purpose:
// it is the whole Pi or nothing and the owner's alone, so ticks would give nothing to differentiate (if ever shared, it
// is as "who manages this Pi", the owner's check), and a seeded Backup thing would invite grants, links and moves that
// make no sense for it. So it registers only that hook, under its own name: the one exception to `ThingHooks` holding
// the kinds' hooks (asked of p4's port, ERNDL-1269). A workspace this Pi backed up nothing for changes nothing;
// deleting a workspace with sessions in it tells of each. With no target chosen, the rows just go (no backup to reach);
// a target that does not open throws, and the things layer tries again. A restore takes only what the restored index
// lists, so a deleted session never comes back through it.

import {
	type Context,
	contribute,
	type FacetHost,
	type P3Principal,
	type Reference,
	type TableItem,
} from "@earendil-works/p3/v1";
import { ThingHooks } from "@earendil-works/p3/v1/server";
import { CatchUp } from "./catch-up.ts";
import { BackupStore } from "./store.ts";
import { BackupTargets, type BackupTargetType } from "./targets.ts";
import { openOwnersTarget } from "./uploads.ts";

/** Registers the deletion of a removed session's backup on `host`, as a `workspaceGone` hook. */
export function serveDeletions(host: FacetHost<P3Principal>): void {
	contribute(host, "backup.deletions", (self) => {
		const store = self.get(BackupStore, {});
		const catchUp = self.get(CatchUp, {});
		const targets = self.registry(BackupTargets);
		self.contribute(ThingHooks, {
			kind: "backup",
			workspaceGone: (workspace, ctx) => deleteBackupOf(workspace, { store, catchUp, targets: targets.value }, ctx),
		});
	});
}

/** What deleting a session's backup reads and writes: the backup store, the catch-up and the target types. */
export type Deleting = {
	readonly store: Reference<typeof BackupStore>;
	readonly catchUp: Reference<typeof CatchUp>;
	readonly targets: ReadonlyMap<string, TableItem<BackupTargetType>>;
};

/**
 * Deletes session `session`'s backup at the target, then its rows; nothing for one this Pi backed up nothing for. A
 * target that does not open rejects (the rows stay, the caller tries again); with none chosen the rows just go.
 */
export async function deleteBackupOf(
	session: string,
	{ store, catchUp, targets }: Deleting,
	context: Context,
): Promise<void> {
	if (!(await store.has({ session }, context))) return;
	if (store.target.value !== null) {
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
