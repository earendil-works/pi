// One session store's uploads to the backup target, on the session's worker: Chord's `uploadSession` from the store's
// outbox, run by a `FlushScheduler` soon after each commit (about 200 ms after an urgent one), with the last sequence
// the target holds kept beside the store, per target (`backup/<target id>/`). Ported from p2's backup
// (`apps/p2/plugins/backup/uploader.ts`) without its accounts (no target here has one yet); the relay's refusals
// (`uploads.ts`) become states: no target is `paused` (`no_target`), a target not reachable `retrying`, an invalid
// one `stopped` (`invalid_target`).

import { join } from "node:path";
import { BACKGROUND_CONTEXT, type ChordStore, type Context, PluginError } from "@earendil-works/p3/v1";
import {
	FileSyncStateStore,
	FlushScheduler,
	type SessionSyncUploader,
	type SyncFileSystem,
	type UploadResult,
	uploadSession,
} from "@earendil-works/p3/v1/worker";
import { type BackupState, type BackupStatus, INVALID_TARGET, NO_TARGET } from "./contract.ts";

/** What `BackupUploader` is given: the store, where it uploads to and as which device, and where it reports. */
export type BackupUploaderOptions = {
	/** The session's store, its outbox on. */
	readonly store: ChordStore;
	/** The session: its store's name at the target. */
	readonly session: string;
	/** This Pi server's device (`SessionBackup.device`), the one its slots carry. */
	readonly device: string;
	/** Where the store's slots are created: only `putBatch` (an upload never reads the target). */
	readonly remote: SessionSyncUploader;
	/** The folder the bookmark is kept in: `backup/<target id>` beside the store. */
	readonly bookmarks: string;
	readonly files: SyncFileSystem;
	/** Where the backup stands, after each upload or failure. */
	readonly report: (status: BackupStatus) => void;
	/** Scheduler delays, for tests. */
	readonly intervalMs?: number;
	readonly urgentMs?: number;
};

/** One store's uploads. `committed` after each commit; `close` uploads once more and stops. */
export class BackupUploader {
	readonly #options: BackupUploaderOptions;
	readonly #scheduler: FlushScheduler;
	readonly #state: FileSyncStateStore;
	/** A history that cannot be fixed by retrying, or an invalid target, stopped uploads: no flush runs again. */
	#stopped = false;

	constructor(options: BackupUploaderOptions) {
		this.#options = options;
		this.#state = new FileSyncStateStore(options.files, options.bookmarks);
		this.#scheduler = new FlushScheduler({
			flush: () => this.#flush(BACKGROUND_CONTEXT),
			setTimer: (callback, delayMs) => {
				const timer = setTimeout(callback, delayMs);
				timer.unref();
				return () => clearTimeout(timer);
			},
			now: Date.now,
			onError: (error) => this.#failed(error),
			...(options.intervalMs === undefined ? {} : { intervalMs: options.intervalMs }),
			...(options.urgentMs === undefined ? {} : { urgentMs: options.urgentMs }),
		});
		// Whatever the store holds that the target does not (commits from before a restart), soon.
		this.#scheduler.notify(false);
	}

	/** The store committed; `urgent` for what should leave the machine soon (`isUrgentCommit`). */
	committed(urgent: boolean): void {
		this.#scheduler.notify(urgent);
	}

	/** Uploads what is left and stops, as the worker stops; a failure rejects (the commits stay in the outbox). */
	close(): Promise<void> {
		return this.#scheduler.close();
	}

	/** Stops without uploading again: backup was turned off, or the target changed. The commits stay in the outbox. */
	stop(): Promise<void> {
		this.#stopped = true;
		return this.#scheduler.close();
	}

	async #flush(context: Context): Promise<void> {
		// Stopped: nothing is retried (the scheduler's backoff, or the next commit, would retry forever).
		if (this.#stopped) return;
		this.#report({ kind: "uploading" }, await this.#synced(context));
		let result = await this.#upload(context);
		if (result.type === "remote_empty") {
			// The backup was deleted at the target, maybe while this Pi was offline, so nothing cleared the bookmark:
			// start over, the whole store from the start.
			await this.#state.delete(this.#options.session, context);
			result = await this.#upload(context);
		}
		const synced = await this.#synced(context);
		switch (result.type) {
			case "uploaded":
			case "idle":
				this.#report({ kind: "synced" }, synced);
				return;
			// A target emptied again within this flush: a target that does not keep what it took.
			case "remote_empty":
			case "diverged":
				this.#stop(
					{ kind: "stopped", reason: "diverged", error: "the backup's history is not this store's" },
					synced,
				);
				return;
			case "behind":
				this.#stop({ kind: "stopped", reason: "behind", error: "the store lost commits the backup holds" }, synced);
				return;
			case "refused":
				this.#stop(
					{ kind: "stopped", reason: "refused", error: `the target refused the slot (${result.reason})` },
					synced,
				);
				return;
		}
	}

	/** A failed flush as a state: the relay's refusals by their code, anything else passing (retried with backoff). */
	#failed(error: unknown): void {
		const message = error instanceof Error ? error.message : String(error);
		const code = error instanceof PluginError ? error.code : undefined;
		if (code === NO_TARGET) this.#report({ kind: "paused", reason: "no_target" }, undefined);
		else if (code === INVALID_TARGET)
			this.#stop({ kind: "stopped", reason: "invalid_target", error: message }, undefined);
		else this.#report({ kind: "retrying", error: message }, undefined);
	}

	#upload(context: Context): Promise<UploadResult> {
		const { store, session, device, remote } = this.#options;
		return uploadSession({ sessionId: session, device, source: store, store: remote, state: this.#state, context });
	}

	/**
	 * Stops uploads until the worker starts again: retrying cannot fix it (another Pi wrote the history, the target
	 * refused a body for good or cannot work, the store lost what it uploaded). The commits stay in the outbox.
	 */
	#stop(state: BackupState, synced: number | undefined): void {
		this.#stopped = true;
		this.#report(state, synced);
	}

	#report(state: BackupStatus["state"], syncedHead: number | undefined): void {
		this.#options.report({ state, ...(syncedHead === undefined ? {} : { syncedHead }), at: Date.now() });
	}

	async #synced(context: Context): Promise<number | undefined> {
		return (await this.#state.get(this.#options.session, context))?.syncedHead;
	}
}

/** The folder of a session's upload bookmarks for target `target`, beside its store in the worker's directory `dir`. */
export function bookmarksOf(dir: string, target: string): string {
	return join(dir, "backup", target);
}
