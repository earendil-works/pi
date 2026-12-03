// The server's own store, backed up (ERNDL-1157): the session index (each session's row, its name and place, who may
// see it) and the rest of the server's data, uploaded the way a session's worker uploads its store (`StoreUploads`), by
// the server itself straight to the owner's target (no relay). Its outbox turns on once any session is backed up and
// never off again (off would drop the commits it recorded). Its name at the target is `server-<device id>`: two Pis
// backing up to one account never meet. Its bookmark is in the data directory (`backup/<target id>/`); its status stays
// in memory (`ServerBackup.status`, the owner's `Backups.server`): stored, every upload would be a commit, and that
// commit another upload. A commit uploads within 5 seconds, as a session's ordinary one; paused or stopped, the 7-day
// and 2,500-commit cap of `pause.ts` holds here too.
//
// The index first: before a session's slot goes up, the relay asks for one upload of the server store and waits for its
// answer, whatever it is (`SessionBackup.begin`, `server.ts`), so a session at the target has its row there too: a box
// thrown away right after a session was made leaves no session without its name and place. Never waiting longer than
// that one try: an index that cannot upload (stopped, or failing) must not stop every session's backup; its own
// uploader keeps retrying.
//
// What goes up is the whole store: the rows of sessions whose own backup is off too (their name, state, the notes
// inside them), as one outbox holds them all; leaving a session's rows out is a per-session filter the things layer
// would have to define (ERNDL-1157). Secrets go up sealed only: a login's credential is ciphertext in the store, its
// key in a vault outside the data directory (the secrets plugin).

import {
	type Context,
	contribute,
	type FacetHost,
	local,
	method,
	nul,
	type P3Principal,
	union,
	until,
	untilAborted,
} from "@earendil-works/p3/v1";
import {
	FileSyncStateStore,
	FlushScheduler,
	NodeExecutionEnv,
	type PutBatchResult,
	ServerRuntime,
	type SessionSyncUploader,
	type SyncBody,
	uploadSession,
} from "@earendil-works/p3/v1/server";
import { BackupStatus } from "./contract.ts";
import { BackupDevice } from "./device.ts";
import { BackupStore } from "./store.ts";
import { StoreUploads } from "./store-uploads.ts";
import { BackupTargets } from "./targets.ts";
import { BackupUploader } from "./uploader.ts";
import { openOwnersTarget, Uploads } from "./uploads.ts";

/** The server store's backup: where it stands, and one upload now (the relay's, before a session's slot). */
export const ServerBackup = local("backup.server", {
	version: 1,
	params: {},
	members: {
		/** Where the server store's backup stands; `null` before its first status (no session backed up yet). In memory. */
		status: union([BackupStatus, nul()]),
		/** Uploads what the target lacks of the server store now, and answers once that try settled, whatever it was. */
		upload: method(),
	},
});

/** Serves `ServerBackup` on `host`, and keeps it running while the server runs. */
export function serveServerBackup(host: FacetHost<P3Principal>): void {
	host.serve(ServerBackup, (_params, self) => {
		const { store, dataDir } = self.registry(ServerRuntime).value;
		const backup = self.get(BackupStore, {});
		const device = self.get(BackupDevice, {});
		const slots = self.get(Uploads, {});
		const targets = self.registry(BackupTargets);
		const status = self.writable<BackupStatus | null>(null);
		const files = new NodeExecutionEnv({ cwd: dataDir });
		const uploads = new StoreUploads({
			store,
			dir: dataDir,
			files,
			on: () => backup.anyBackedUp.value,
			target: () => backup.target.value?.id,
			uploader: (bookmarks, report) => {
				const name = `server-${device.device.value}`;
				return new BackupUploader({
					sync: { uploadSession, FlushScheduler, FileSyncStateStore },
					store,
					session: name,
					device: device.device.value,
					remote: new TargetRemote((ctx) => openOwnersTarget(backup.target.value, targets.value, ctx)),
					bookmarks,
					files,
					report,
					describe: async (copy, at, context) => {
						await slots.describe({ session: name, copy, at }, context);
					},
				});
			},
			// In memory only: stored, every upload would be a commit, and that commit another upload.
			report: (now) => status.set(now),
		});
		// The outbox, as a session's worker turns its own on: once backed up, never off again.
		self.on(backup.anyBackedUp, async ({ value }, ctx) => {
			if (value) await store.setOutbox(true, ctx);
		});
		self.onLive(async (ctx) => {
			// The device id first: the store's name at the target.
			await until(device.device, (id) => id !== "", ctx);
			await uploads.run([backup.anyBackedUp, backup.target], ctx);
		});
		return {
			status: self.derive([status], ([now]) => now),
			upload: async () => {
				await uploads.uploader?.uploadNow();
				return null;
			},
		};
	});

	// The server store's backup runs from the start, not once something asks for it.
	contribute(host, "backup.server-run", (self) => {
		const server = self.get(ServerBackup, {});
		self.onLive(async (ctx) => {
			const watch = await server.status.watch(ctx);
			try {
				await untilAborted(ctx);
			} finally {
				await watch.stop();
			}
		});
	});
}

/** The server store's slots, straight to the owner's target: opened at each slot, as the relay opens it. */
class TargetRemote implements SessionSyncUploader {
	readonly #open: (context: Context) => ReturnType<typeof openOwnersTarget>;

	constructor(open: (context: Context) => ReturnType<typeof openOwnersTarget>) {
		this.#open = open;
	}

	async putBatch(
		sessionId: string,
		after: number,
		to: number,
		_device: string,
		body: SyncBody,
		context: Context,
		options: { readonly archive?: boolean } = {},
	): Promise<PutBatchResult> {
		const target = await this.#open(context);
		try {
			return await target.remote.putBatch(sessionId, after, to, target.device, body, context, options);
		} finally {
			await target.close(context);
		}
	}
}
