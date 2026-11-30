// Session sync over a Chord store's outbox: upload the commits after the last sequence a copy shares with a remote
// into a slot the remote creates once, pull a copy forward with `applyBatch`, restore from an archive, fold history
// into snapshots, and decide when to upload. The remote and the host's sync state are interfaces (`remote.ts`).
//
// Bounded memory: bodies are streams (`batch.ts`). An upload reads the outbox a page at a time and stops a batch at
// `BATCH_BYTES`; a pull applies a batch in chunks of at most `APPLY_BYTES`; a snapshot is exported and imported as it
// streams. Nothing holds a whole batch, snapshot or store, so a Durable Object's isolate (128 MB) can run it.

import type { Context } from "../context/index.ts";
import { applyBatch } from "../store/apply-batch.ts";
import type { Backend } from "../store/backend.ts";
import { importStore } from "../store/import.ts";
import type { OutboxCommit } from "../store/outbox.ts";
import { type ChordStore, openStore, type Store } from "../store/store.ts";
import { decodeBatchLines, decodeSnapshot, encodeLogLines, encodeSnapshot, type SyncBody } from "./batch.ts";
import { encodeLogLine, LogFormatError } from "./lines.ts";
import {
	type BatchInfo,
	HistoryUnavailableError,
	LOG_START,
	type PutBatchResult,
	type RefusalReason,
	remoteHead,
	remoteHistory,
	type Seq,
	type SessionSyncMaintenance,
	type SessionSyncStore,
	type SessionSyncUploader,
} from "./remote.ts";

/** Commits read from the outbox per page at most. */
const OUTBOX_PAGE = 100;
/** About how much one outbox page holds: the count of the next page follows the size of the commits read. */
const PAGE_BYTES = 1024 * 1024;
/**
 * Where an upload ends a batch: once its lines (before compression) reach this size. One commit larger than this is
 * a batch of its own.
 */
export const BATCH_BYTES = 8 * 1024 * 1024;
/** How much of a batch a pull holds before it applies it: commits are applied in chunks of about this size. */
export const APPLY_BYTES = 4 * 1024 * 1024;

/**
 * What a host keeps for each copy of a session it syncs: the last sequence the copy shares with the remote. Commits
 * after it are the copy's own and not uploaded yet. When this is lost, a copy without commits of its own takes the
 * remote's head; one with commits finds out by uploading.
 */
export type SyncState = {
	/** Absent before the copy shared anything with the remote. */
	readonly syncedHead?: Seq;
	/**
	 * A fingerprint of the commit at `syncedHead` as it was uploaded (`fingerprint`), when the outbox still held it.
	 * A copy whose store lost uploaded commits (a power loss under SQLite's `synchronous = NORMAL`) and committed again
	 * past `syncedHead` holds another commit there: the upload compares the two and answers `behind`.
	 */
	readonly syncedHash?: string;
	/**
	 * Set while a pull applies a batch or snapshot ending here: a local head up to it holds the remote's commits, not
	 * the copy's own. A pull that fails clears it; only a crash leaves it, and the host pulls again before the copy
	 * commits (else its own commits up to here would count as the remote's).
	 */
	readonly pulling?: Seq;
};

/** The last sequence a copy shares with the remote, counting commits an interrupted pull applied. */
function sharedHead(state: SyncState | undefined, local: Seq): Seq {
	if (state?.pulling !== undefined && local <= state.pulling) return local;
	return state?.syncedHead ?? LOG_START;
}

/** Where a host keeps each copy's `SyncState`, by session. */
export interface SyncStateStore {
	get(sessionId: string, context: Context): Promise<SyncState | undefined>;
	set(sessionId: string, state: SyncState, context: Context): Promise<void>;
	/** Forget a session's state: its next upload starts from the beginning (after `remote_empty`, or a deleted copy). */
	delete(sessionId: string, context: Context): Promise<void>;
}

/** A store's head as a sequence: `lastSeq`, 0 for a store without commits. */
export function storeHead(store: Store): Seq {
	return store.lastSeq;
}

/** The store keeps no outbox, or its outbox no longer holds the commits a sync needs. */
export class OutboxUnavailableError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "OutboxUnavailableError";
	}
}

function outboxOf(store: Store) {
	if (store.outbox === undefined) {
		throw new OutboxUnavailableError("The session's store has no outbox: open it with { outbox: true } to sync it");
	}
	return store.outbox;
}

/** The outbox commits after `after`, a page of at most `limit`. */
export async function readOutbox(store: Store, after: Seq, limit: number, context: Context): Promise<OutboxCommit[]> {
	const outbox = outboxOf(store);
	if (after < outbox.floor) {
		throw new OutboxUnavailableError(`The outbox starts after ${outbox.floor}, past the synced head ${after}`);
	}
	return outbox.read(after, limit, context);
}

export type UploadResult =
	| { readonly type: "uploaded"; readonly head: Seq }
	/** Nothing was committed since the last upload. */
	| { readonly type: "idle" }
	/**
	 * Another device continued the session from `at` first. This copy's commits after `at` are a different history,
	 * which must not go into this session's: the host backs the copy up whole under a new remote id (a conflicted copy,
	 * named for where it came from), and the local session keeps its id.
	 */
	| { readonly type: "diverged"; readonly at: Seq }
	/**
	 * The remote holds no history for the session, though this copy shared it up to `at`: the remote's copy was deleted
	 * (or the remote was reset) since. The host decides whether to start over: forget the sync state, and the next upload
	 * sends the whole store from the start.
	 */
	| { readonly type: "remote_empty"; readonly at: Seq }
	/**
	 * The copy lost commits it had uploaded, for example to a power loss: its head is below `syncedHead`, or it committed
	 * again past it, and its commit at `syncedHead` is not the one uploaded (`SyncState.syncedHash`). Its commits reuse
	 * the lost ones' sequences, so nothing is uploaded. Pull what it lost before the copy commits again; a pull applies
	 * from the local head.
	 */
	| { readonly type: "behind"; readonly head: Seq; readonly syncedHead: Seq }
	/**
	 * The remote refused the next slot for good (`RefusalReason`): the bookmark and the outbox stay as they were, and
	 * uploading again sends the same slot. The host stops uploading until whatever was refused is fixed.
	 */
	| { readonly type: "refused"; readonly reason: RefusalReason };

/**
 * Upload what this copy committed since it last shared the remote's history, from the store's outbox, and trim the
 * outbox through what the remote acknowledged. Every device continues a session as its own; whichever creates the slot
 * first continues the session, so an upload that is acknowledged stays.
 *
 * Where the outbox does not reach back to what the copy shares with the remote, the next slot is an archive slot: the
 * store's `export()` at its head. For a session the remote does not have yet, that is its first slot (the outbox was
 * turned on later, or trimmed, as for a copy backed up under a new id after it diverged); for one it has, the slot
 * after its head (the outbox was turned off, dropping commits not uploaded yet, and on again), so the history goes on
 * from a full state.
 *
 * A slot this device created already is an upload whose response was lost: the remote has the history up to its end,
 * and the upload goes on from there.
 */
export async function uploadSession(options: {
	readonly sessionId: string;
	readonly device: string;
	readonly source: Store;
	/** Only `putBatch` is used: an upload creates slots and never reads the remote. */
	readonly store: SessionSyncUploader;
	readonly state: SyncStateStore;
	readonly context: Context;
}): Promise<UploadResult> {
	const { sessionId, device, source, store, state, context } = options;
	const outbox = outboxOf(source);
	const saved = await state.get(sessionId, context);
	let synced = sharedHead(saved, storeHead(source));
	// The commit at the bookmark is in the outbox again only after the store lost uploaded commits (the trim through it
	// was lost too); one that differs from the one uploaded was made since, on top of a gap the remote does not know.
	if (saved?.syncedHash !== undefined && saved.syncedHead === synced) {
		const commit = await commitAt(source, synced, context);
		if (commit !== undefined && (await fingerprint(commit)) !== saved.syncedHash) {
			return { type: "behind", head: storeHead(source), syncedHead: synced };
		}
	}
	let uploaded: Seq | undefined;
	while (true) {
		// Read again on every pass: a slot this device already holds may end past what the copy still has.
		const head = storeHead(source);
		if (head < synced) return { type: "behind", head, syncedHead: synced };
		let to: Seq;
		let body: SyncBody;
		let archive = false;
		let close: (() => Promise<void>) | undefined;
		if (outbox.floor > synced) {
			const snapshot = await exportSnapshot(source, context);
			to = snapshot.to;
			body = snapshot.body;
			close = snapshot.close;
			archive = true;
		} else {
			const range = await outboxRange(source, synced, context);
			if (range === undefined)
				return uploaded === undefined ? { type: "idle" } : { type: "uploaded", head: uploaded };
			to = range.to;
			body = encodeLogLines(range.lines ?? outboxLines(source, synced, to, context));
		}
		const after = synced;
		let result: PutBatchResult;
		try {
			result = await store.putBatch(sessionId, after, to, device, body, context, archive ? { archive } : {});
		} finally {
			// A remote that answered without reading the archive leaves the export holding the commit queue.
			await close?.();
		}
		if (result.type === "refused") return { type: "refused", reason: result.reason };
		// A history that does not end at `after` is another one too: the remote never held this copy's past `after`.
		if (result.type === "not_head")
			return result.head === LOG_START ? { type: "remote_empty", at: after } : { type: "diverged", at: after };
		if (result.type === "exists" && result.device !== device) return { type: "diverged", at: after };
		synced = result.type === "created" ? to : result.to;
		const commit = await commitAt(source, synced, context);
		const syncedHash = commit === undefined ? undefined : await fingerprint(commit);
		await state.set(sessionId, { syncedHead: synced, ...(syncedHash === undefined ? {} : { syncedHash }) }, context);
		const trimmable = Math.min(synced, source.lastSeq);
		if (trimmable > outbox.floor) await outbox.trim(trimmable, context);
		if (result.type === "created") uploaded = to;
	}
}

/** The outbox's commit at `seq`, or `undefined` when the outbox no longer (or never) held it. */
async function commitAt(store: Store, seq: Seq, context: Context): Promise<OutboxCommit | undefined> {
	const outbox = outboxOf(store);
	if (seq <= outbox.floor || seq > store.lastSeq) return undefined;
	const [commit] = await outbox.read(seq - 1, 1, context);
	return commit?.seq === seq ? commit : undefined;
}

/** A commit's fingerprint: the SHA-256 of its encoded line, hex. Web Crypto: it runs in Node and in Workers alike. */
async function fingerprint(commit: OutboxCommit): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(encodeLogLine(commit)));
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Where the next batch after `after` ends: the outbox read a page at a time, holding one page, until the lines reach
 * `BATCH_BYTES` (one commit at least). Undefined when the outbox has nothing after `after`. A batch within the first
 * page comes with its lines, encoded already, so its body needs no second read: the usual case, a few commits.
 */
async function outboxRange(
	store: Store,
	after: Seq,
	context: Context,
): Promise<{ readonly to: Seq; readonly lines?: readonly string[] } | undefined> {
	let to: Seq | undefined;
	let bytes = 0;
	const pages = new OutboxPages(store, after, context);
	const first = await pages.next();
	let onFirst = true;
	scan: for (let page = first; page.length > 0; page = await pages.next()) {
		onFirst = page === first;
		for (const { commit, line } of page) {
			if (to !== undefined && bytes + line.length > BATCH_BYTES) break scan;
			bytes += line.length;
			to = commit.seq;
		}
		if (bytes >= BATCH_BYTES) break;
	}
	if (to === undefined) return undefined;
	if (!onFirst) return { to };
	return { to, lines: first.filter(({ commit }) => commit.seq <= to).map(({ line }) => line) };
}

/** The log lines of the outbox commits after `after` through `to`, a page at a time, as the body is read. */
async function* outboxLines(store: Store, after: Seq, to: Seq, context: Context): AsyncGenerator<string> {
	const pages = new OutboxPages(store, after, context);
	let at = after;
	while (at < to) {
		const page = await pages.next();
		if (page.length === 0) throw new OutboxUnavailableError(`The outbox ends at ${at}, before ${to}`);
		for (const { commit, line } of page) {
			if (commit.seq > to) return;
			yield line;
			at = commit.seq;
		}
	}
}

/** An outbox commit with its log line, encoded once: the line's length is the commit's size in a batch. */
type Line = { readonly commit: OutboxCommit; readonly line: string };

/**
 * Pages of the outbox after a sequence, each about `PAGE_BYTES`, each commit with its line: the outbox reads by count,
 * so the next page's count follows the lines read so far (`OUTBOX_PAGE` to start, one commit at least). A run of large
 * commits reads one at a time instead of `OUTBOX_PAGE` of them at once.
 */
class OutboxPages {
	readonly #store: Store;
	readonly #context: Context;
	#after: Seq;
	#limit = OUTBOX_PAGE;
	#done = false;

	constructor(store: Store, after: Seq, context: Context) {
		this.#store = store;
		this.#after = after;
		this.#context = context;
	}

	async next(): Promise<readonly Line[]> {
		if (this.#done) return [];
		const commits = await readOutbox(this.#store, this.#after, this.#limit, this.#context);
		if (commits.length < this.#limit) this.#done = true;
		if (commits.length === 0) return [];
		this.#after = commits.at(-1)!.seq;
		const page = commits.map((commit) => ({ commit, line: encodeLogLine(commit) }));
		const average = page.reduce((size, { line }) => size + line.length, 0) / page.length;
		this.#limit = Math.max(1, Math.min(OUTBOX_PAGE, Math.floor(PAGE_BYTES / average)));
		return page;
	}
}

/** A snapshot of a store being exported: where it ends, its body, and `close()` for when the body is not read to the end. */
type ExportedSnapshot = { readonly to: Seq; readonly body: SyncBody; close(): Promise<void> };

/**
 * The store's state as a streamed snapshot body. The export holds the store's commit queue from its first part until
 * the body is read to the end or `close()` is called, so `to` (its manifest's `lastSeq`) is exactly what it holds.
 */
async function exportSnapshot(store: Store, context: Context): Promise<ExportedSnapshot> {
	const parts = store.export(context);
	const first = await parts.next();
	if (first.done || first.value.kind !== "manifest") {
		await parts.return?.(undefined);
		throw new Error("A store export does not start with its manifest");
	}
	const manifest = first.value;
	return {
		to: manifest.lastSeq,
		body: encodeSnapshot(
			(async function* () {
				yield manifest;
				yield* parts;
			})(),
		),
		close: async () => {
			await parts.return?.(undefined);
		},
	};
}

/**
 * Apply a batch body to `store` as it streams, in chunks of about `APPLY_BYTES`, skipping the commits the store has
 * (a pull resuming inside a batch). Each chunk is one `applyBatch()` transaction; a pull stopped between chunks
 * resumes after the last applied one. The body must end exactly at its slot's end `to`: a commit past it, or a body
 * that stops before it, is a body that does not match its slot (`LogFormatError`), and the copy would otherwise claim
 * history the remote's slots do not have.
 */
async function applyBody(store: ChordStore, body: SyncBody, to: Seq, context: Context): Promise<void> {
	let chunk: OutboxCommit[] = [];
	let bytes = 0;
	for await (const line of decodeBatchLines(body)) {
		if (line.commit.seq > to) throw new LogFormatError(`A batch ending at ${to} holds commit ${line.commit.seq}`);
		if (line.commit.seq <= store.lastSeq) continue;
		chunk.push(line.commit);
		bytes += line.bytes;
		if (bytes >= APPLY_BYTES) {
			await applyBatch(store, chunk, context);
			chunk = [];
			bytes = 0;
		}
	}
	if (chunk.length > 0) await applyBatch(store, chunk, context);
	if (store.lastSeq !== to) throw new LogFormatError(`A batch ending at ${to} stops at ${store.lastSeq}`);
}

/** This copy has commits it has not uploaded: upload them first, which may find that the copy diverged. */
export class UnsyncedCommitsError extends Error {
	constructor(sessionId: string, localHead: Seq, syncedHead: Seq) {
		super(
			`This copy of session ${sessionId} is at ${localHead}, past what it shares with the remote (${syncedHead})`,
		);
		this.name = "UnsyncedCommitsError";
	}
}

/** The copy a pull applies to: an open store, or an empty backend to restore the session into. */
export type LocalCopy =
	| { readonly kind: "store"; readonly store: Store }
	| { readonly kind: "empty"; readonly backend: Backend };

/**
 * Apply what the remote has after the local head; into an empty backend, that restores the session (from the newest
 * archive along its history, if any) and opens its store with an outbox. Resolves with the store, which the caller
 * owns and closes. Nothing may hold the store's claims (no `StoreStorage`, no Harness): `applyBatch()` refuses then.
 *
 * A copy with commits it has not uploaded rejects with `UnsyncedCommitsError` instead of getting the remote's commits
 * spliced onto its own. A copy whose history folding removed, or that an archive slot continues (a full state, which
 * does not apply on top of a store), rejects with `HistoryUnavailableError` and restores into a fresh backend.
 */
export async function pullSession(options: {
	readonly sessionId: string;
	readonly store: SessionSyncStore;
	readonly local: LocalCopy;
	readonly state: SyncStateStore;
	readonly context: Context;
}): Promise<{ readonly store: Store; readonly head: Seq }> {
	const { sessionId, store: remote, local, state, context } = options;
	const listing = await remote.list(sessionId, context);
	let target: Store | undefined = local.kind === "store" ? local.store : undefined;
	const at = () => (target === undefined ? LOG_START : storeHead(target));
	// A store copy is its own target from the start: only an empty backend has none yet, opened when first needed.
	const targetStore = async (): Promise<Store> => {
		target ??= await openStore((local as Extract<LocalCopy, { kind: "empty" }>).backend, context, { outbox: true });
		return target;
	};
	const synced = sharedHead(await state.get(sessionId, context), at());
	if (at() > synced) throw new UnsyncedCommitsError(sessionId, at(), synced);
	const history = remoteHistory(listing, at());
	let marked = false;
	try {
		const bodies: { readonly to: Seq; readonly archive: boolean; read(): Promise<SyncBody | undefined> }[] = [];
		if (history.snapshot !== undefined) {
			const snapshot = history.snapshot;
			bodies.push({ to: snapshot, archive: true, read: () => remote.getSnapshot(sessionId, snapshot, context) });
		}
		for (const batch of history.batches) {
			bodies.push({
				to: batch.to,
				archive: batch.archive === true,
				read: () => remote.getBatch(sessionId, batch.after, context),
			});
		}
		for (const body of bodies) {
			if (body.to <= at()) continue;
			const opened = await body.read();
			if (opened === undefined) throw new HistoryUnavailableError(at());
			await readBody(opened, async (bytes) => {
				marked = true;
				await state.set(sessionId, { syncedHead: at(), pulling: body.to }, context);
				if (body.archive) {
					// An archive restores a whole store: only into an empty backend.
					if (target !== undefined || local.kind !== "empty") throw new HistoryUnavailableError(at());
					target = await importStore(local.backend, decodeSnapshot(bytes), context, { outbox: true });
					if (target.lastSeq !== body.to) {
						throw new LogFormatError(`A store archive ending at ${body.to} holds ${target.lastSeq}`);
					}
				} else {
					// Every `Store` is a `ChordStore` (its public face), and applying a batch takes the store's own steps.
					await applyBody((await targetStore()) as ChordStore, bytes, body.to, context);
				}
			});
			await state.set(sessionId, { syncedHead: at() }, context);
		}
		const store = await targetStore();
		const head = at();
		if (head < remoteHead(listing)) throw new HistoryUnavailableError(head);
		await state.set(sessionId, { syncedHead: head }, context);
		// What the remote holds needs no upload: the outbox keeps only this copy's own commits.
		const outbox = store.outbox;
		if (outbox !== undefined && head > outbox.floor) await outbox.trim(head, context);
		return { store, head };
	} catch (error) {
		// `pulling` covers a pull a crash stopped; one that failed while this process runs ends here. What the copy has
		// now is the remote's, and a commit of its own after this must not count as the remote's (it would never be
		// uploaded). The original error is the one to report, also when this write fails.
		if (marked) await state.set(sessionId, { syncedHead: at() }, context).catch(() => {});
		// A store this pull opened is the caller's only on success.
		if (local.kind === "empty" && target !== undefined) await target.close(context).catch(() => {});
		throw error;
	}
}

/**
 * Run `read` over a remote's body, then release the body: also when `read` stopped early or never started it. A body
 * may hold a file or a connection until its iterator's `return()`, which `for await` calls only once it started.
 */
async function readBody(body: SyncBody, read: (body: SyncBody) => Promise<void>): Promise<void> {
	const iterator = body[Symbol.asyncIterator]();
	try {
		await read({ [Symbol.asyncIterator]: () => iterator });
	} finally {
		await iterator.return?.();
	}
}

/**
 * Fold a session's history into one snapshot: restore it into `scratch` (an empty backend; a file or a Durable Object's
 * SQLite storage, not `:memory:`, so the restored store is not held in memory), upload its `export()` as a snapshot, drop the commits of the batches it covers, keeping their
 * slots taken, and delete older snapshots. The remote runs this, not clients.
 */
export async function foldSession(options: {
	readonly sessionId: string;
	readonly store: SessionSyncMaintenance;
	readonly scratch: Backend;
	readonly context: Context;
}): Promise<Seq | undefined> {
	const { sessionId, store, scratch, context } = options;
	const listing = await store.list(sessionId, context);
	const history = remoteHistory(listing);
	if (history.batches.length + (history.snapshot === undefined ? 0 : 1) < 2) return undefined;
	const restored = await pullSession({
		sessionId,
		store,
		local: { kind: "empty", backend: scratch },
		state: new ScratchState(),
		context,
	});
	try {
		const snapshot = await exportSnapshot(restored.store, context);
		try {
			await store.putSnapshot(sessionId, snapshot.to, snapshot.body, context);
		} finally {
			await snapshot.close();
		}
		await store.foldBatches(
			sessionId,
			// Every slot the snapshot covers, also those before an archive slot the restore started from.
			listing.batches
				.filter((batch: BatchInfo) => batch.to <= snapshot.to && batch.folded !== true)
				.map((batch) => batch.after),
			context,
		);
		await store.deleteSnapshots(
			sessionId,
			listing.snapshots.filter((at) => at < snapshot.to),
			context,
		);
		return snapshot.to;
	} finally {
		await restored.store.close(context);
	}
}

/** Sync state for a restore nobody continues. */
class ScratchState implements SyncStateStore {
	#state: SyncState | undefined;
	async get(): Promise<SyncState | undefined> {
		return this.#state;
	}
	async set(_sessionId: string, state: SyncState): Promise<void> {
		this.#state = state;
	}
	async delete(): Promise<void> {
		this.#state = undefined;
	}
}

export type FlushSchedulerOptions = {
	readonly flush: () => Promise<unknown>;
	/** Arms a timer and returns its disarm. */
	readonly setTimer: (callback: () => void, delayMs: number) => () => void;
	readonly now: () => number;
	/** A failed flush; the scheduler retries it with backoff. */
	readonly onError: (error: unknown) => void;
	/** Delay of an ordinary flush after a commit. Default 5 seconds. */
	readonly intervalMs?: number;
	/** Delay of a flush after an urgent commit. Default 200 milliseconds. */
	readonly urgentMs?: number;
	/** First retry delay after a failed flush, doubling up to `maxRetryMs`. Default 1 second. */
	readonly retryMs?: number;
	/** Default 1 minute. */
	readonly maxRetryMs?: number;
};

/**
 * Decides when to flush: some time after a commit, sooner after an urgent one, one flush at a time. Commits that arrive
 * during a flush keep their urgency and schedule the next one when it ends. A failed flush is retried with backoff
 * until one succeeds, so the last commits of a turn do not wait for the next commit; until then no commit schedules a
 * flush before the retry.
 */
export class FlushScheduler {
	readonly #options: FlushSchedulerOptions;
	#due: number | undefined;
	#disarm: (() => void) | undefined;
	#running: Promise<void> | undefined;
	/** When the commits that arrived during a flush want the next one. */
	#pendingDue: number | undefined;
	#failures = 0;
	/** After a failed flush, the retry's time: no flush is armed before it. Once the retry ran it lies in the past. */
	#notBefore: number | undefined;
	#closed = false;

	constructor(options: FlushSchedulerOptions) {
		this.#options = options;
	}

	/** A commit landed. */
	notify(urgent: boolean): void {
		if (this.#closed) return;
		const due = this.#options.now() + (urgent ? (this.#options.urgentMs ?? 200) : (this.#options.intervalMs ?? 5000));
		if (this.#running !== undefined) {
			this.#pendingDue = Math.min(this.#pendingDue ?? due, due);
			return;
		}
		this.#arm(due);
	}

	/** Flush now, after a flush underway, and stop scheduling. A failure rejects. */
	async close(): Promise<void> {
		this.#closed = true;
		this.#disarm?.();
		this.#disarm = undefined;
		this.#due = undefined;
		await this.#running;
		await this.#options.flush();
	}

	#arm(wanted: number): void {
		// A commit during a backoff waits for the retry: else a busy session retried a down remote every urgent delay.
		const due = Math.max(wanted, this.#notBefore ?? wanted);
		if (this.#due !== undefined && this.#due <= due) return;
		this.#disarm?.();
		this.#due = due;
		this.#disarm = this.#options.setTimer(() => void this.#run(), Math.max(0, due - this.#options.now()));
	}

	#run(): Promise<void> {
		this.#disarm = undefined;
		this.#due = undefined;
		this.#running = (async () => {
			let retry: number | undefined;
			try {
				await this.#options.flush();
				this.#failures = 0;
			} catch (error) {
				this.#options.onError(error);
				const delay = (this.#options.retryMs ?? 1000) * 2 ** this.#failures;
				this.#failures++;
				retry = this.#options.now() + Math.min(delay, this.#options.maxRetryMs ?? 60_000);
				this.#notBefore = retry;
			} finally {
				this.#running = undefined;
			}
			if (this.#closed) return;
			const pending = this.#pendingDue;
			this.#pendingDue = undefined;
			// A retry waits for its backoff even when commits arrived: they flush with it.
			const due = retry ?? pending;
			if (due !== undefined) this.#arm(due);
		})();
		return this.#running;
	}
}
