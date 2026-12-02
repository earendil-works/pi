// A paused store's outbox (ERNDL-1159): while nothing uploads a session's store (backup off, no target chosen, or
// stopped until the owner acts), its outbox keeps every commit, so it could grow for good. Once 7 days passed since
// uploads stopped (still in use after a week: the owner does not want it backed up), or 2,500 commits are pending (half
// an average working session, about 3 hours of work, as per Cristina's usage: 1,910 pi and p2 sessions, ERNDL-1159),
// every pending commit is dropped at once: a partial trim would leave a gap anyway. Resuming then uploads one full copy
// (Chord's `uploadSession`, an outbox that no longer reaches the bookmark). Never while uploads only fail and retry
// (offline): those commits are the newest work not backed up yet, and their batches cost less than a full copy. Checked
// when uploads stop, at the worker's start and every 1,000 commits: the count is the store's own numbers (`lastSeq`
// less the outbox's floor), no row is read.

import { join } from "node:path";
import type { ChordStore, Context } from "@earendil-works/p3/v1";
import type { SyncFileSystem } from "@earendil-works/p3/v1/worker";

/** Pending commits past which a paused store's outbox is dropped. */
export const MAX_PENDING = 2_500;

/** How long uploads may stay stopped before a store's pending commits are dropped. */
export const MAX_PAUSE_MS = 7 * 24 * 60 * 60 * 1000;

/** How many commits pass between two checks while paused. */
const CHECK_EVERY = 1_000;

/** A session's outbox while its uploads stop: when they stopped, kept beside its bookmarks, and the trim. */
export class PausedOutbox {
	readonly #store: ChordStore;
	readonly #files: SyncFileSystem;
	/** `backup/paused.json` in the worker's directory: `{ since }`, while uploads are stopped. */
	readonly #file: string;
	#paused = false;
	#commits = 0;

	constructor(store: ChordStore, files: SyncFileSystem, dir: string) {
		this.#store = store;
		this.#files = files;
		this.#file = join(dir, "backup", "paused.json");
	}

	/** Uploads stopped: keeps when (the first time only), then checks. */
	async paused(context: Context): Promise<void> {
		this.#paused = true;
		if ((await this.#since(context)) === undefined) {
			const made = await this.#files.createDir(join(this.#file, ".."), { recursive: true }, context);
			if (!made.ok) throw made.error;
			const written = await this.#files.writeFile(this.#file, JSON.stringify({ since: Date.now() }), context);
			if (!written.ok) throw written.error;
		}
		await this.check(context);
	}

	/** Uploads run again: nothing is dropped from here on. */
	async resumed(context: Context): Promise<void> {
		this.#paused = false;
		const removed = await this.#files.remove(this.#file, { force: true }, context);
		if (!removed.ok) throw removed.error;
	}

	/** The store committed: every `CHECK_EVERY` commits while paused, a check. */
	committed(context: Context): void {
		if (!this.#paused || ++this.#commits % CHECK_EVERY !== 0) return;
		void this.check(context).catch(() => {});
	}

	/** Drops every pending commit when uploads stopped long enough ago, or too many are pending. */
	async check(context: Context): Promise<void> {
		const outbox = this.#store.outbox;
		if (!this.#paused || outbox === undefined) return;
		const pending = this.#store.lastSeq - outbox.floor;
		if (pending === 0) return;
		const since = (await this.#since(context)) ?? Date.now();
		if (pending >= MAX_PENDING || Date.now() - since >= MAX_PAUSE_MS) await outbox.trim(this.#store.lastSeq, context);
	}

	/**
	 * When uploads stopped, `undefined` while they run; a file this code did not write counts as none (a file on disk:
	 * a trust boundary).
	 */
	async #since(context: Context): Promise<number | undefined> {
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
