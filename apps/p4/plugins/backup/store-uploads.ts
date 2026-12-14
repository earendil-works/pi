// A store's uploads following its backup (`StoreUploads`): one `BackupUploader` for the chosen target while the store
// is backed up, stopped when it no longer is (`paused`: `off`) or no target is chosen (`paused`: `no_target`), and made
// anew for another target (its bookmark is its own). While nothing uploads, the outbox's cap (`pause.ts`) counts. The
// same for a session's store (its worker, `worker.ts`) and the server's own (`server-backup.ts`): they differ only in
// what "backed up" means, where a status goes and how an uploader reaches the target.

import {
	BACKGROUND_CONTEXT,
	type ChordStore,
	type Context,
	epochNow,
	untilAborted,
	type Watchable,
} from "@earendil-works/p4/v1";
import type { SyncFileSystem } from "@earendil-works/p4/v1/worker";
import type { BackupStatus, BackupTargetId } from "./contract.ts";
import { PausedOutbox } from "./pause.ts";
import { type BackupUploader, bookmarksOf } from "./uploader.ts";

/** What a store's uploads follow, and what they are made with. */
export type StoreUploadsOptions = {
	readonly store: ChordStore;
	/** The directory its bookmarks (`backup/<target id>/`) and its pause file are in. */
	readonly dir: string;
	readonly files: SyncFileSystem;
	/** Whether the store is backed up now. */
	readonly on: () => boolean;
	/** The chosen target's id now; `undefined` while none is chosen. */
	readonly target: () => BackupTargetId | undefined;
	/** A new uploader, its bookmarks (the target's own) in `bookmarks`, reporting through `report`. */
	readonly uploader: (bookmarks: string, report: (status: BackupStatus) => void) => BackupUploader;
	/** Where each status goes, with the target an uploader's status is for (`undefined`: paused, no uploader). */
	readonly report: (status: BackupStatus, target: BackupTargetId | undefined) => void;
};

/** A store's uploads, following whether it is backed up and where backups go. */
export class StoreUploads {
	readonly #options: StoreUploadsOptions;
	readonly #pause: PausedOutbox;
	#running: { readonly target: BackupTargetId; readonly uploader: BackupUploader } | undefined;
	/**
	 * Whether a status went out (an uploader's, or a pause): turned off, a store that said where it stood says `off`
	 * (else its last word, "no place chosen", would stand after the owner chose one with backup off).
	 */
	#reported = false;
	/**
	 * The follows, one at a time: two watches may call back at once, and a pause still being written must not land
	 * after the resume that followed it (the cap would count while uploads run).
	 */
	#queue: Promise<void> = Promise.resolve();

	constructor(options: StoreUploadsOptions) {
		this.#options = options;
		this.#pause = new PausedOutbox(options.store, options.files, options.dir);
	}

	/** The uploader now; `undefined` while nothing uploads. */
	get uploader(): BackupUploader | undefined {
		return this.#running?.uploader;
	}

	/**
	 * Follows `watchables` (what `on` and `target` read) and the store's commits until `context` aborts; then what is
	 * left goes once more (a failure keeps it in the outbox for the next start).
	 */
	async run(watchables: readonly Watchable<unknown>[], context: Context): Promise<void> {
		const stops: (() => unknown)[] = [];
		try {
			stops.push(
				this.#options.store.onCommitted(
					() => {
						this.#running?.uploader.committed(false);
						this.#pause.committed(BACKGROUND_CONTEXT);
					},
					() => {},
				),
			);
			for (const watchable of watchables) {
				const watch = await watchable.watch(context);
				stops.push(() => watch.stop());
				// A watch calls back on changes only: the start is the call below.
				watch.start(async () => this.#serial());
			}
			await this.#serial();
			await untilAborted(context);
		} finally {
			for (const stop of stops) await stop();
			// A follow still under way (a pause being written) ends before the store's owner goes: else its write lands in
			// a directory being removed, and the pause's time is lost.
			await this.#queue;
			const last = this.#running;
			this.#running = undefined;
			await last?.uploader.close().catch(() => {});
			// Then the pause's own changes, joined after the last that can queue one: a commit's check, and the pause the
			// final flush's report queues when it stops (an invalid target).
			await this.#pause.settled();
		}
	}

	/** Runs `#follow` once the follows before it settled. */
	#serial(): Promise<void> {
		const run = this.#queue.then(() => this.#follow());
		this.#queue = run.then(
			() => {},
			() => {},
		);
		return run;
	}

	/** Starts, keeps or stops the uploader to match whether the store is backed up and where backups go now. */
	async #follow(): Promise<void> {
		const { store, dir, on, target: targetNow, uploader, report } = this.#options;
		const enabled = on();
		const target = targetNow();
		if (!enabled || target === undefined) {
			const was = this.#running;
			await this.#stopRunning();
			if (!enabled && (was !== undefined || this.#reported))
				this.#report({ state: { kind: "paused", reason: "off" }, reportedAt: epochNow() });
			if (enabled) this.#report({ state: { kind: "paused", reason: "no_target" }, reportedAt: epochNow() });
			// Backed up, or was (its outbox is on): paused. A store never backed up has nothing to drop.
			if (enabled || store.outbox !== undefined) await this.#pause.paused(BACKGROUND_CONTEXT);
			return;
		}
		if (this.#running?.target === target) return;
		await this.#stopRunning();
		// Uploads run (or retry, offline): nothing pending is dropped.
		await this.#pause.resumed(BACKGROUND_CONTEXT);
		const made = uploader(bookmarksOf(dir, target), (status) => {
			this.#reported = true;
			this.#paused(status);
			report(status, target);
		});
		this.#running = { target, uploader: made };
	}

	/** A status of no uploader (paused). */
	#report(status: BackupStatus): void {
		this.#reported = true;
		this.#options.report(status, undefined);
	}

	/** A stopped uploader uploads nothing more: the store is paused. */
	#paused(status: BackupStatus): void {
		if (status.state.kind === "stopped") void this.#pause.paused(BACKGROUND_CONTEXT).catch(() => {});
	}

	async #stopRunning(): Promise<void> {
		const stopped = this.#running;
		this.#running = undefined;
		await stopped?.uploader.stop();
	}
}
