// One session store's uploads to the backup target, on the session's worker: Chord's `uploadSession` from the store's
// outbox, run by a `FlushScheduler` soon after each commit (about 200 ms after an urgent one), with the last sequence
// the target holds kept beside the store, per target (`backup/<target id>/`). Ported from p2's backup
// (`apps/p2/plugins/backup/uploader.ts`) without its accounts (no target here has one yet); the relay's refusals
// (`uploads.ts`) become states: no target is `paused` (`no_target`), a target not reachable `retrying`, an invalid
// one `stopped` (`invalid_target`), each with the target's own reason (its message: the folder missing, the account
// signed out); any other failure `retrying` with the plugin's message and the failure's words as details.

import { randomBytes } from "node:crypto";
// machine-paths: this worker's own data folder, on the server's machine (never a machine's path).
import { join } from "node:path";
import {
	BACKGROUND_CONTEXT,
	type ChordStore,
	type Context,
	checkValue,
	epochNow,
	type MessageData,
	PluginError,
	type Problem,
} from "@earendil-works/p4/v1";
// Types only: a module both facets use loads neither facet's API at run time (the server's may not load `/v1/worker`);
// the functions come with `sync`.
import type {
	FileSyncStateStore,
	FlushScheduler,
	SessionSyncUploader,
	SyncFileSystem,
	UploadResult,
	uploadSession,
} from "@earendil-works/p4/v1/worker";
import type { BackupState, BackupStatus, BackupTargetId } from "./contract.ts";
import { messages, stoppedMessage } from "./messages.ts";
import { CopyId, copyName, type DeviceId, INVALID_TARGET, NO_TARGET, SESSION_GONE, UNREACHABLE } from "./own.ts";

/** Chord's upload pieces, from the facet's own API: `/v1/worker` on a session's worker, `/v1/server` on the server. */
export type SyncKit = {
	readonly uploadSession: typeof uploadSession;
	readonly FlushScheduler: typeof FlushScheduler;
	readonly FileSyncStateStore: typeof FileSyncStateStore;
};

/** What `BackupUploader` is given: the store, where it uploads to and as which device, and where it reports. */
export type BackupUploaderOptions = {
	/** Chord's upload pieces (`SyncKit`). */
	readonly sync: SyncKit;
	/** The session's store, its outbox on. */
	readonly store: ChordStore;
	/** Its store's name at the target: the session's id, or the server store's name (`server-backup.ts`). */
	readonly name: string;
	/** This Pi server's device (`SessionBackup.device`), the one its slots carry. */
	readonly device: DeviceId;
	/** Where the store's slots are created: only `putBatch` (an upload never reads the target). */
	readonly remote: SessionSyncUploader;
	/** The folder the bookmark is kept in: `backup/<target id>` beside the store. */
	readonly bookmarks: string;
	readonly files: SyncFileSystem;
	/** Where the backup stands, after each upload or failure. */
	readonly report: (status: BackupStatus) => void;
	/** Writes copy `copy`'s metadata at the target (`SessionBackup.describe`), made at `at` (ISO time). */
	readonly describe: (copy: CopyId, at: string, context: Context) => Promise<void>;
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
	/** The store's name at the target, once read (`#name`). */
	#current: string | undefined;
	/** The flushes, one at a time: the scheduler's and `uploadNow`'s share one bookmark and one outbox. */
	#queue: Promise<void> = Promise.resolve();

	constructor(options: BackupUploaderOptions) {
		this.#options = options;
		this.#state = new options.sync.FileSyncStateStore(options.files, options.bookmarks);
		this.#scheduler = new options.sync.FlushScheduler({
			flush: () => this.#serial(() => this.#flush(BACKGROUND_CONTEXT)),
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

	/**
	 * Uploads what the target lacks now, after a flush underway, and answers once that try settled, whatever its outcome
	 * (reported as the scheduler's are). The server store's upload before a session's slot (`server-backup.ts`).
	 */
	async uploadNow(): Promise<void> {
		await this.#serial(() => this.#flush(BACKGROUND_CONTEXT)).catch((error: unknown) => this.#failed(error));
	}

	/** Runs `flush` once the flushes before it settled. */
	#serial(flush: () => Promise<void>): Promise<void> {
		const run = this.#queue.then(flush);
		this.#queue = run.then(
			() => {},
			() => {},
		);
		return run;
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
		let name = await this.#name(context);
		this.#report({ kind: "uploading" }, await this.#synced(name, context));
		let result = await this.#upload(name, context);
		if (result.type === "remote_empty") {
			// The backup was deleted at the target, maybe while this Pi was offline, so nothing cleared the bookmark:
			// start over, the whole store from the start.
			await this.#state.delete(name, context);
			result = await this.#upload(name, context);
		}
		if (result.type === "diverged" && name === this.#options.name) {
			// Another Pi continued the session first: this store goes up whole as a copy, both histories kept.
			name = await this.#copy(context);
			result = await this.#upload(name, context);
		}
		const synced = await this.#synced(name, context);
		switch (result.type) {
			case "uploaded":
			case "idle":
				this.#report({ kind: "synced" }, synced);
				return;
			// A target emptied again within this flush (a target that does not keep what it took), or a copy diverged.
			case "remote_empty":
			case "diverged":
				this.#stop({ kind: "stopped", reason: "diverged", problem: stopped("diverged", "") }, synced);
				return;
			case "behind":
				this.#stop({ kind: "stopped", reason: "behind", problem: stopped("behind", "") }, synced);
				return;
			case "refused":
				this.#stop({ kind: "stopped", reason: "refused", problem: stopped("refused", result.reason) }, synced);
				return;
		}
	}

	/** A failed flush as a state: the relay's refusals by their code, anything else passing (retried with backoff). */
	#failed(error: unknown): void {
		const code = error instanceof PluginError ? error.code : undefined;
		// Deleted: nothing more goes up, and nothing is reported (the session has no row to report to).
		if (code === SESSION_GONE) this.#stopped = true;
		else if (code === NO_TARGET) this.#report({ kind: "paused", reason: "no_target" }, undefined);
		else if (code === INVALID_TARGET)
			this.#stop({ kind: "stopped", reason: "invalid_target", problem: problemOf(error) }, undefined);
		else this.#report({ kind: "retrying", problem: problemOf(error) }, undefined);
	}

	#upload(name: string, context: Context): Promise<UploadResult> {
		const { store, device, remote, sync } = this.#options;
		return sync.uploadSession({ sessionId: name, device, source: store, store: remote, state: this.#state, context });
	}

	/** The store's name at the target: the session, or its copy once it diverged (`<session>.copy`, read once). */
	async #name(context: Context): Promise<string> {
		if (this.#current !== undefined) return this.#current;
		const { files, bookmarks, name } = this.#options;
		const read = await files.readTextFile(join(bookmarks, `${name}.copy`), context);
		// A missing pointer is a store not copied; any other failure to read it fails (the file system's answer).
		if (!read.ok && (read.error as { readonly code?: unknown }).code !== "not_found") throw read.error;
		const copy = read.ok ? copyOf(read.value) : undefined;
		this.#current = copyName(name, copy);
		return this.#current;
	}

	/**
	 * Starts a copy: its metadata at the target first (what it is a copy of, filled in by the server), then the pointer
	 * beside the bookmark, written whole (flushed, renamed, its folder flushed), so the next start uploads the copy too.
	 * A crash in between leaves a copy with metadata only, and the next start makes another.
	 */
	async #copy(context: Context): Promise<string> {
		const { files, bookmarks, name, describe } = this.#options;
		// A copy's id is made here.
		const copy = randomBytes(4).toString("hex") as CopyId;
		const at = new Date().toISOString();
		await describe(copy, at, context);
		const pointer = join(bookmarks, `${name}.copy`);
		const temporary = `${pointer}.tmp`;
		for (const step of [
			() => files.createDir(bookmarks, { recursive: true }, context),
			() => files.writeFile(temporary, JSON.stringify({ copy, copyOf: name, at }), context),
			() => files.flushFile(temporary, context),
			() => files.renameFile(temporary, pointer, context),
			() => files.flushDir(bookmarks, context),
		]) {
			const done = await step();
			if (!done.ok) throw done.error;
		}
		this.#current = copyName(name, copy);
		return this.#current;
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
		this.#options.report({ state, ...(syncedHead === undefined ? {} : { syncedHead }), reportedAt: epochNow() });
	}

	async #synced(name: string, context: Context): Promise<number | undefined> {
		return (await this.#state.get(name, context))?.syncedHead;
	}
}

/** A stop for `reason` in the plugin's words, with `details` (the target's own reason; `""`: none). */
function stopped(reason: "diverged" | "behind" | "refused", details: string): Problem {
	return { message: stoppedMessage(reason), details };
}

/**
 * The problem a failed flush is: the target's own reason when the relay refused it as unreachable or invalid (its
 * refusal carries the target's message, `uploads.ts`), else the plugin's "the upload failed" with the failure's words.
 */
function problemOf(error: unknown): Problem {
	if (error instanceof PluginError && (error.code === UNREACHABLE || error.code === INVALID_TARGET)) {
		// The relay's own refusals carry the target's message as their details (`openOwnersTarget`).
		return { message: (error.details as { readonly message: MessageData }).message, details: "" };
	}
	return {
		message: messages.message("uploadFailed"),
		details: error instanceof Error ? error.message : String(error),
	};
}

/** The folder of a session's upload bookmarks for target `target`, beside its store in the worker's directory `dir`. */
export function bookmarksOf(dir: string, target: BackupTargetId): string {
	return join(dir, "backup", target);
}

/** The copy a pointer file names, or `undefined` for one this code did not write (a file on disk: a trust boundary). */
function copyOf(text: string): CopyId | undefined {
	try {
		const stored: unknown = JSON.parse(text);
		const copy =
			typeof stored === "object" && stored !== null ? (stored as { readonly copy?: unknown }).copy : undefined;
		// Checked against its schema: a copy's id, read back as one.
		return checkValue(CopyId, copy) === undefined ? (copy as CopyId) : undefined;
	} catch {
		return undefined;
	}
}
