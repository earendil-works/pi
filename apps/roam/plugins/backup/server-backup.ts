// The server's own store backed up (the session index and the rest of its data), by the server straight to the target.
// Its outbox turns on once the Pi is backed up and never off again (off would drop the commits it recorded). Its name
// at the target is `server-<device id>`: two Pis backing up to one account never meet. Its status stays in memory:
// stored, every upload would be a commit, and that commit another upload. Paused or stopped, the 30-day drop of
// `pause.ts` holds here too.
//
// The index first: before a session's slot goes up, the relay asks for one upload of the server store and waits for its
// answer, whatever it is, so a box thrown away right after a session was made leaves no session at the target without
// its name and place. Never longer than that one try: an index that cannot upload must not stop every session's
// backup; its own uploader keeps retrying.
//
// Secrets go up sealed only (target §15). Its description at the target names the machine it runs on, so a restore
// lists the backup by it.

import { hostname } from "node:os";
import {
	type Context,
	contribute,
	type FacetHost,
	type JsonObject,
	method,
	nul,
	type PiRoamPrincipal,
	union,
	until,
} from "@earendil-works/pi-roam/v1";
import {
	effectsOpen,
	FileSyncStateStore,
	FlushScheduler,
	NodeExecutionEnv,
	type PutBatchResult,
	ServerRuntime,
	type SessionSyncUploader,
	type SyncBody,
	uploadSession,
} from "@earendil-works/pi-roam/v1/server";
import { BackupKind, BackupStatus, type BackupTargetId } from "./contract.ts";
import { BackupDevice } from "./device.ts";
import { backupPlugin } from "./plugin.ts";
import { BackupStore } from "./store.ts";
import { StoreUploads } from "./store-uploads.ts";
import { BackupTargets } from "./targets.ts";
import { BackupUploader } from "./uploader.ts";
import { openOwnersTarget, Uploads } from "./uploads.ts";

/** The server store's backup: where it stands, and one upload now (the relay's, before a session's slot). */
export const ServerBackup = backupPlugin.local("server", {
	// 2: a state says why as a problem (`BackupState` version 2); a status is the chosen target's only.
	version: 2,
	params: {},
	members: {
		/**
		 * Where the server store's backup stands at the chosen target; `null` before its first status there (no session
		 * backed up yet, or another target chosen since). In memory.
		 */
		status: union([BackupStatus, nul()]),
		/** Uploads what the target lacks of the server store now, and answers once that try settled, whatever it was. */
		upload: method(),
	},
});

/** Serves `ServerBackup` on `host`, and keeps it running while the server runs. */
export function serveServerBackup(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ServerBackup, (_params, self) => {
		const { store, dataDir } = self.registry(ServerRuntime).value;
		const backup = self.get(BackupStore, {});
		const device = self.get(BackupDevice, {});
		const slots = self.get(Uploads, {});
		const targets = self.registry(BackupTargets);
		// Uploads run while backup is on and a lock on it isn't being applied: a gate closing stops the running one.
		const open = effectsOpen(self, BackupKind.name);
		const active = self.derive([backup.enabled, open], ([on, effects]) => on && effects);
		// The last status with the target its uploader uploaded to (`undefined`: paused, no uploader).
		const status = self.writable<{
			readonly status: BackupStatus;
			readonly target: BackupTargetId | undefined;
		} | null>(null);
		const files = new NodeExecutionEnv({ cwd: dataDir });
		const uploads = new StoreUploads({
			store,
			dir: dataDir,
			files,
			on: () => active.value,
			target: () => backup.target.value?.target,
			uploader: (bookmarks, report) => {
				const name = `server-${device.device.value}`;
				return new BackupUploader({
					sync: { uploadSession, FlushScheduler, FileSyncStateStore },
					store,
					name,
					device: device.device.value,
					remote: new TargetRemote((ctx) => openOwnersTarget(backup.target.value, targets.value, ctx), name, {
						name: MACHINE,
					}),
					bookmarks,
					files,
					report,
					describe: async (copy, at, context) => {
						await slots.describe({ name, copy, at }, context);
					},
				});
			},
			// In memory only: stored, every upload would be a commit, and that commit another upload.
			report: (now, target) => status.set({ status: now, target }),
		});
		// The outbox, as a session's worker turns its own on: once backed up, never off again.
		self.on(backup.enabled, async ({ value }, ctx) => {
			if (value) await store.setOutbox(true, ctx);
		});
		self.onLive(async (ctx) => {
			// The device id first: the store's name at the target.
			await until(device.device, (id) => id !== "", ctx);
			await uploads.run([active, backup.target], ctx);
		});
		return {
			// An uploader's status for a target chosen before says nothing of the chosen one.
			status: self.derive([status, backup.target], ([now, chosen]) =>
				now === null || (now.target !== undefined && now.target !== chosen?.target) ? null : now.status,
			),
			upload: async () => {
				await uploads.uploader?.uploadNow();
				return null;
			},
		};
	});

	// The server store's backup runs from the start, not once something asks for it: the reference keeps it live.
	contribute(host, backupPlugin.id("server-run"), (self) => {
		self.get(ServerBackup, {});
	});
}

/** The machine this server runs on, as its backup names it to a restore: its host name, without `.local`. */
const MACHINE = hostname().replace(/\.local$/, "");

/**
 * The server store's slots, straight to the owner's target: opened at each slot, as the relay opens it. After its
 * first slot that went up (or was there already) in this run, it writes the store's description (`description`: the
 * machine's name), what a restore lists the backup by; a failed write is tried again after the next slot, never
 * failing the upload.
 */
class TargetRemote implements SessionSyncUploader {
	readonly #open: (context: Context) => ReturnType<typeof openOwnersTarget>;
	readonly #name: string;
	readonly #description: JsonObject;
	#described = false;

	constructor(open: (context: Context) => ReturnType<typeof openOwnersTarget>, name: string, description: JsonObject) {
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
		try {
			const result = await target.remote.putBatch(sessionId, after, to, target.device, body, context, options);
			// Only the store's own name: a copy (`<name>.<id>`) is described by the uploader as a copy.
			if (!this.#described && sessionId === this.#name && (result.type === "created" || result.type === "exists")) {
				await target.remote.putMeta(sessionId, this.#description, context).then(
					() => {
						this.#described = true;
					},
					() => {},
				);
			}
			return result;
		} finally {
			await target.close(context);
		}
	}
}
