// A paused store's outbox (ERNDL-1159): while nothing uploads a store (backup off, no target chosen, or stopped until
// the owner acts), its outbox keeps every commit, so it could grow for good. Once 30 days passed since uploads stopped,
// every pending commit is dropped at once (a partial trim would leave a gap anyway), and the 30 days start over: a long
// pause drops what it holds once a month, never a commit as it lands. Resuming then uploads one full copy (Chord's
// `uploadSession`, an outbox that no longer reaches the bookmark). Never while uploads only fail and retry (offline):
// those commits are the newest work not backed up yet, and their batches cost less than a full copy. Checked when
// uploads stop, at the start and as the store commits: a clock read against the time kept in memory, no file read.
// Every change of the pause (stopped, resumed, a check's drop and its new time) runs one at a time, in call order, so a
// check due when uploads resume lands before the resume and never marks a running store paused again; a commit's
// check is asked once while one is queued (no work per ordinary commit). `settled` waits for what is queued.

// machine-paths: this worker's own data folder, on the server's machine (never a machine's path).
import { join } from "node:path";
import { type ChordStore, type Context, type EpochMs, epochNow } from "@earendil-works/p4/v1";
import type { SyncFileSystem } from "@earendil-works/p4/v1/worker";

/** How long uploads may stay stopped before a store's pending commits are dropped. */
export const MAX_PAUSE_MS = 30 * 24 * 60 * 60 * 1000;

/** A store's outbox while its uploads stop: when they stopped, kept beside its bookmarks, and the drop. */
export class PausedOutbox {
	readonly #store: ChordStore;
	readonly #files: SyncFileSystem;
	/** `backup/paused.json` in the store's directory: `{ since }`, while uploads are stopped. */
	readonly #file: string;
	/** When uploads stopped, as the file says; `undefined` while they run. */
	#pausedAt: EpochMs | undefined;
	/** The changes of the pause, one at a time: the last one queued. */
	#queue: Promise<void> = Promise.resolve();
	/** A commit's check is queued and has not run yet: another commit asks none. */
	#checkQueued = false;

	constructor(store: ChordStore, files: SyncFileSystem, dir: string) {
		this.#store = store;
		this.#files = files;
		this.#file = join(dir, "backup", "paused.json");
	}

	/** Uploads stopped: keeps when (the first time only, so a restart keeps the count), then checks. */
	paused(context: Context): Promise<void> {
		return this.#serial(async () => {
			this.#pausedAt = (await this.#stored(context)) ?? (await this.#write(epochNow(), context));
			await this.#check(context);
		});
	}

	/** Uploads run again: nothing is dropped from here on. */
	resumed(context: Context): Promise<void> {
		return this.#serial(async () => {
			this.#pausedAt = undefined;
			const removed = await this.#files.remove(this.#file, { force: true }, context);
			if (!removed.ok) throw removed.error;
		});
	}

	/** The store committed: while paused, a check once the 30 days are up (one queued at most). */
	committed(context: Context): void {
		if (this.#pausedAt === undefined || this.#checkQueued || epochNow() - this.#pausedAt < MAX_PAUSE_MS) return;
		this.#checkQueued = true;
		void this.#serial(async () => {
			this.#checkQueued = false;
			await this.#check(context);
		}).catch(() => {});
	}

	/** Drops every pending commit once uploads stopped 30 days ago; the 30 days start over. */
	check(context: Context): Promise<void> {
		return this.#serial(() => this.#check(context));
	}

	/** Resolves once every change queued before it settled. */
	settled(): Promise<void> {
		return this.#queue;
	}

	/** `check` at its turn: `#pausedAt` is what the changes before it left. */
	async #check(context: Context): Promise<void> {
		const outbox = this.#store.outbox;
		if (this.#pausedAt === undefined || outbox === undefined) return;
		if (epochNow() - this.#pausedAt < MAX_PAUSE_MS) return;
		if (this.#store.lastSeq > outbox.floor) await outbox.trim(this.#store.lastSeq, context);
		this.#pausedAt = await this.#write(epochNow(), context);
	}

	/** Runs `change` once the changes before it settled. */
	#serial(change: () => Promise<void>): Promise<void> {
		const run = this.#queue.then(change);
		this.#queue = run.then(
			() => {},
			() => {},
		);
		return run;
	}

	/** Writes `pausedAt` as when uploads stopped (the file's `since`, its stored name); answers it. */
	async #write(pausedAt: EpochMs, context: Context): Promise<EpochMs> {
		const made = await this.#files.createDir(join(this.#file, ".."), { recursive: true }, context);
		if (!made.ok) throw made.error;
		const written = await this.#files.writeFile(this.#file, JSON.stringify({ since: pausedAt }), context);
		if (!written.ok) throw written.error;
		return pausedAt;
	}

	/**
	 * When uploads stopped, as stored; `undefined` without the file, and for a file this code did not write (a file on
	 * disk: a trust boundary).
	 */
	async #stored(context: Context): Promise<EpochMs | undefined> {
		const read = await this.#files.readTextFile(this.#file, context);
		if (!read.ok) return undefined;
		try {
			const { since } = JSON.parse(read.value) as { readonly since?: unknown };
			// A time this code wrote, read back as one.
			return Number.isSafeInteger(since) ? (since as EpochMs) : undefined;
		} catch {
			return undefined;
		}
	}
}
