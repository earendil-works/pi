// The server's own store, backed up (ERNDL-1157): the session index (each session's workspace, its name and place, who
// may see it: the things layer's World) and the rest of the server's data, uploaded the way a session's worker uploads
// its store (`StoreUploads`), by the server itself straight to the owner's target (no relay). Its outbox turns on once
// the Pi is backed up and never off again (off would drop the commits it recorded). Its name at the target is
// `server-<device id>`: two Pis backing up to one account never meet. Its bookmark is in the data directory
// (`backup/<target id>/`); its status stays in memory (`ServerBackup.status`, the backup thing's `server`): stored,
// every upload would be a commit, and that commit another upload. A commit uploads within 5 seconds, as a session's
// ordinary one; paused or stopped, the 30-day drop of `pause.ts` holds here too.
//
// The index first: before a session's slot goes up, the relay asks for one upload of the server store and waits for its
// answer, whatever it is (`SessionBackup.begin`, `server.ts`), so a session at the target has its row there too: a box
// thrown away right after a session was made leaves no session without its name and place. Never waiting longer than
// that one try: an index that cannot upload (stopped, or failing) must not stop every session's backup; its own
// uploader keeps retrying.
//
// What goes up is the whole store, one outbox holding every session's rows (their names, places, access, the notes in
// them). Secrets go up sealed only: a credential is kept out of the store's plain data (target §15).
//
// Its description at the target, what a restore tells this Pi's backup from the others by, is written after its slots
// and the sessions' (`description.ts`).

import {
	type Context,
	contribute,
	type FacetHost,
	method,
	nul,
	type P4Principal,
	union,
	until,
	untilAborted,
} from "@earendil-works/p4/v1";
import {
	FileSyncStateStore,
	FlushScheduler,
	NodeExecutionEnv,
	type PutBatchResult,
	ServerRuntime,
	type SessionSyncUploader,
	type SyncBody,
	uploadSession,
} from "@earendil-works/p4/v1/server";
import { BackupStatus, type Counts } from "./contract.ts";
import { Description } from "./description.ts";
import { BackupDevice } from "./device.ts";
import { backupPlugin } from "./plugin.ts";
import { BackupStore } from "./store.ts";
import { StoreUploads } from "./store-uploads.ts";
import { BackupTargets } from "./targets.ts";
import { BackupUploader } from "./uploader.ts";
import { openOwnersTarget, Uploads } from "./uploads.ts";

/** The server store's backup: where it stands, and one upload now (the relay's, before a session's slot). */
export const ServerBackup = backupPlugin.local("server", {
	version: 2,
	params: {},
	members: {
		/**
		 * Where the server store's backup stands; `null` before its first status (no session backed up yet). In memory.
		 */
		status: union([BackupStatus, nul()]),
		/** Uploads what the target lacks of the server store now, and answers once that try settled, whatever it was. */
		upload: method(),
		/** A session's slot went up (the relay's): the description's time moves (see the file's head). */
		backedUp: method(),
	},
});

/** Serves `ServerBackup` on `host`, and keeps it running while the server runs. */
export function serveServerBackup(host: FacetHost<P4Principal>): void {
	host.serve(ServerBackup, (_params, self) => {
		const { store, dataDir } = self.registry(ServerRuntime).value;
		const backup = self.get(BackupStore, {});
		const device = self.get(BackupDevice, {});
		const slots = self.get(Uploads, {});
		const targets = self.registry(BackupTargets);
		const status = self.writable<BackupStatus | null>(null);
		const files = new NodeExecutionEnv({ cwd: dataDir });
		/** The owner's target, opened at each use (`openOwnersTarget`). */
		const open = (ctx: Context) => openOwnersTarget(backup.target.value, targets.value, ctx);
		const description = new Description(
			open,
			() => backup.target.value?.target,
			() => `server-${device.device.value}`,
			() => sessionsIn(backup.counts.value),
		);
		const uploads = new StoreUploads({
			store,
			dir: dataDir,
			files,
			on: () => backup.enabled.value,
			target: () => backup.target.value?.target,
			uploader: (bookmarks, report) => {
				const name = `server-${device.device.value}`;
				return new BackupUploader({
					sync: { uploadSession, FlushScheduler, FileSyncStateStore },
					store,
					name,
					device: device.device.value,
					remote: new TargetRemote(open, name, description),
					bookmarks,
					files,
					report,
					describe: async (copy, at, context) => {
						await slots.describe({ name, copy, at }, context);
					},
				});
			},
			// In memory only: stored, every upload would be a commit, and that commit another upload.
			report: (now) => status.set(now),
		});
		// The outbox, as a session's worker turns its own on: once backed up, never off again.
		self.on(backup.enabled, async ({ value }, ctx) => {
			if (value) await store.setOutbox(true, ctx);
		});
		self.onLive(async (ctx) => {
			// The device id first: the store's name at the target.
			await until(device.device, (id) => id !== "", ctx);
			await uploads.run([backup.enabled, backup.target], ctx);
		});
		return {
			status: self.derive([status], ([now]) => now),
			upload: async () => {
				await uploads.uploader?.uploadNow();
				return null;
			},
			backedUp: async (ctx) => {
				await description.backedUp(ctx);
				return null;
			},
		};
	});

	// The server store's backup runs from the start, not once something asks for it.
	contribute(host, backupPlugin.id("server-run"), (self) => {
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

/** How many sessions `counts` holds: every session the backup knows, in whichever state. */
function sessionsIn(counts: Counts): number {
	return counts.synced + counts.retrying + counts.paused + counts.stopped;
}

/**
 * The server store's slots, straight to the owner's target: opened at each slot, as the relay opens it. A slot of the
 * store's own name that went up, or was there already from this Pi (an upload whose answer was lost), moves its
 * description's time (`Description`).
 */
class TargetRemote implements SessionSyncUploader {
	readonly #open: (context: Context) => ReturnType<typeof openOwnersTarget>;
	readonly #name: string;
	readonly #description: Description;

	constructor(
		open: (context: Context) => ReturnType<typeof openOwnersTarget>,
		name: string,
		description: Description,
	) {
		this.#open = open;
		this.#name = name;
		this.#description = description;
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
		let result: PutBatchResult;
		try {
			result = await target.remote.putBatch(sessionId, after, to, target.device, body, context, options);
		} finally {
			await target.close(context);
		}
		// Only the store's own name: a copy (`<name>.<id>`) is described by the uploader as a copy.
		const up = result.type === "created" || (result.type === "exists" && result.device === target.device);
		if (sessionId === this.#name && up) {
			await this.#description.backedUp(context);
		}
		return result;
	}
}
