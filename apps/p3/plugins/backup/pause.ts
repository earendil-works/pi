// A paused store's outbox (ERNDL-1159): while nothing uploads a store (backup off, no target chosen, or stopped until
// the owner acts), its outbox keeps every commit, so it could grow for good. Once 30 days passed since uploads stopped,
// every pending commit is dropped at once (a partial trim would leave a gap anyway), and the 30 days start over: a long
// pause drops what it holds once a month, never a commit as it lands. Resuming then uploads one full copy (Chord's
// `uploadSession`, an outbox that no longer reaches the bookmark). Never while uploads only fail and retry (offline):
// those commits are the newest work not backed up yet, and their batches cost less than a full copy. Checked when
// uploads stop, at the start and as the store commits: a clock read against the time kept in memory, no file read.

import { join } from "node:path";
import type { ChordStore, Context } from "@earendil-works/p3/v1";
import type { SyncFileSystem } from "@earendil-works/p3/v1/worker";

/** How long uploads may stay stopped before a store's pending commits are dropped. */
export const MAX_PAUSE_MS = 30 * 24 * 60 * 60 * 1000;

/** A store's outbox while its uploads stop: when they stopped, kept beside its bookmarks, and the drop. */
export class PausedOutbox {
	readonly #store: ChordStore;
	readonly #files: SyncFileSystem;
	/** `backup/paused.json` in the store's directory: `{ since }`, while uploads are stopped. */
	readonly #file: string;
	/** When uploads stopped, as the file says; `undefined` while they run. */
	#since: number | undefined;

	constructor(store: ChordStore, files: SyncFileSystem, dir: string) {
		this.#store = store;
		this.#files = files;
		this.#file = join(dir, "backup", "paused.json");
	}

	/** Uploads stopped: keeps when (the first time only, so a restart keeps the count), then checks. */
	async paused(context: Context): Promise<void> {
		this.#since = (await this.#stored(context)) ?? (await this.#write(Date.now(), context));
		await this.check(context);
	}

	/** Uploads run again: nothing is dropped from here on. */
	async resumed(context: Context): Promise<void> {
		this.#since = undefined;
		const removed = await this.#files.remove(this.#file, { force: true }, context);
		if (!removed.ok) throw removed.error;
	}

	/** The store committed: while paused, a check once the 30 days are up. */
	committed(context: Context): void {
		if (this.#since === undefined || Date.now() - this.#since < MAX_PAUSE_MS) return;
		void this.check(context).catch(() => {});
	}

	/** Drops every pending commit once uploads stopped 30 days ago; the 30 days start over. */
	async check(context: Context): Promise<void> {
		const outbox = this.#store.outbox;
		if (this.#since === undefined || outbox === undefined) return;
		if (Date.now() - this.#since < MAX_PAUSE_MS) return;
		if (this.#store.lastSeq > outbox.floor) await outbox.trim(this.#store.lastSeq, context);
		this.#since = await this.#write(Date.now(), context);
	}

	/** Writes `since` as when uploads stopped; answers it. */
	async #write(since: number, context: Context): Promise<number> {
		const made = await this.#files.createDir(join(this.#file, ".."), { recursive: true }, context);
		if (!made.ok) throw made.error;
		const written = await this.#files.writeFile(this.#file, JSON.stringify({ since }), context);
		if (!written.ok) throw written.error;
		return since;
	}

	/**
	 * When uploads stopped, as stored; `undefined` without the file, and for a file this code did not write (a file on
	 * disk: a trust boundary).
	 */
	async #stored(context: Context): Promise<number | undefined> {
		const read = await this.#files.readTextFile(this.#file, context);
		if (!read.ok) return undefined;
		try {
			const { since } = JSON.parse(read.value) as { readonly since?: unknown };
			return Number.isSafeInteger(since) ? (since as number) : undefined;
		} catch {
			return undefined;
		}
	}
}
