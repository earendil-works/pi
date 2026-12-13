// A remote store in a directory (`FileSystemSyncRemote`): a backup's folder target, and the remote of the sync tests.

import type { Context } from "../context/index.ts";
import type { SyncBody } from "./batch.ts";
import { isNotFound, type SyncFileReader, type SyncFileSystem, unwrap } from "./files.ts";
import {
	type BatchInfo,
	type JsonObject,
	LOG_START,
	type PutBatchResult,
	type RemoteListing,
	type Seq,
	type SessionChanges,
	type SessionSyncMaintenance,
} from "./remote.ts";

const pad = (value: number): string => String(value).padStart(16, "0");
/** How much of a body is read from its file at a time. */
const READ_CHUNK = 256 * 1024;

/** One buffer as a body. */
async function* once(bytes: Uint8Array): SyncBody {
	yield bytes;
}
const SLOT_NAME = /^(\d{16})\.json$/;
const SNAPSHOT_NAME = /^(\d{16})\.batch$/;
const SESSION_ID = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

/**
 * A session's head file: where its history ends, and the device and creation time (milliseconds since the epoch, by
 * the clock of the host writing the directory) of the slot that ends it; a file from before they were kept has neither.
 */
type HeadFile = { readonly head: Seq; readonly device?: string; readonly at?: number };

/** A session ID names a file or directory: refuse anything that could leave the root. */
export function checkSessionId(sessionId: string): string {
	if (!SESSION_ID.test(sessionId)) throw new Error(`Invalid session ID for a sync directory: ${sessionId}`);
	return sessionId;
}

/**
 * A remote store in a directory, laid out as the real remote is: per session, one slot per batch start, holding where
 * the batch ends and which device created it, and snapshots named by their end. As the real remote, it creates a slot
 * only where the history ends.
 *
 * One process writes a directory, through one instance, and the instance writes a session's files one write at a time:
 * creating a slot is a check, then a write, so two uploads of a session cannot both create it, and two writes of one
 * file (two `putMeta` at once) cannot share its temporary file. Across processes nothing guards it (the file
 * operations have no exclusive create): an app with several processes routes their writes through one.
 *
 * Every file is flushed to disk before it is renamed into place, and its directory after, before the write resolves:
 * a slot answered created survives a power loss with its body. A session's `slots` and `batches` are made once, before
 * its first file, with their names flushed in the session's directory and the session's in the root. The root is the
 * host's: never made here (a missing root fails the write: it may be a drive not connected), and its own name is the
 * host's to flush. The head of a session's history is kept in a file, written after each slot, so creating one reads a
 * few files, not every slot; it also names the slot's device and when it was created, for the listing.
 *
 * ```text
 * {root}/{session}/slots/{after}.json     { after, to, device, archive?, folded? }, written once
 * {root}/{session}/batches/{after}.batch  the commits (or an archive), until folded
 * {root}/{session}/snapshots/{to}.batch   a store archive
 * {root}/{session}/head.json             { head, device, at }: where the history ends, or a little before it, and
 *                                        the device and time of the slot that ends there
 * {root}/{session}/meta.json             the host's description, last write wins
 * ```
 */
export class FileSystemSyncRemote implements SessionSyncMaintenance {
	readonly #fs: SyncFileSystem;
	readonly #root: string;
	/** Each session's write under way, so the next waits for it: the last one queued, by session. */
	readonly #writing = new Map<string, Promise<unknown>>();

	constructor(fs: SyncFileSystem, root: string) {
		this.#fs = fs;
		this.#root = root;
	}

	putBatch(
		sessionId: string,
		after: Seq,
		to: Seq,
		device: string,
		body: SyncBody,
		context: Context,
		options: { readonly archive?: boolean } = {},
	): Promise<PutBatchResult> {
		return this.#queued(sessionId, () => this.#create(sessionId, after, to, device, body, context, options));
	}

	/** Runs `write` once the session's writes queued before it are done. */
	#queued<T>(sessionId: string, write: () => Promise<T>): Promise<T> {
		const previous = this.#writing.get(sessionId) ?? Promise.resolve();
		const run = previous.then(write);
		const settled = run.catch(() => {});
		this.#writing.set(sessionId, settled);
		void settled.then(() => {
			if (this.#writing.get(sessionId) === settled) this.#writing.delete(sessionId);
		});
		return run;
	}

	/** `putBatch` once no other write of the session is under way. */
	async #create(
		sessionId: string,
		after: Seq,
		to: Seq,
		device: string,
		body: SyncBody,
		context: Context,
		options: { readonly archive?: boolean },
	): Promise<PutBatchResult> {
		const existing = await this.#slot(sessionId, after, context);
		if (existing !== undefined) return { type: "exists", to: existing.to, device: existing.device };
		const filed = await this.#headFile(sessionId, context);
		const { head } = await this.#chainEnd(sessionId, filed?.head ?? LOG_START, context);
		if (after !== head) return { type: "not_head", head };
		if (filed === undefined) await this.#makeDirectories(sessionId, context);
		await this.#write(sessionId, ["batches"], `${pad(after)}.batch`, body, context);
		// The slot is written last: it is what makes the batch exist.
		const slot: BatchInfo = { after, to, device, ...(options.archive === true ? { archive: true as const } : {}) };
		await this.#write(
			sessionId,
			["slots"],
			`${pad(after)}.json`,
			once(new TextEncoder().encode(JSON.stringify(slot))),
			context,
		);
		await this.#write(
			sessionId,
			[],
			"head.json",
			once(new TextEncoder().encode(JSON.stringify({ head: to, device, at: Date.now() } satisfies HeadFile))),
			context,
		);
		return { type: "created" };
	}

	/**
	 * Where the session's history ends: the head file, then the chain of slots after it. A crash between a slot and the
	 * head file leaves the file behind by that slot; a directory written before head files walks the chain once.
	 */
	async #head(sessionId: string, context: Context): Promise<HeadFile> {
		const filed = await this.#headFile(sessionId, context);
		const { head, last } = await this.#chainEnd(sessionId, filed?.head ?? LOG_START, context);
		// Past the file: the last slot's device, and no time (the file was to keep it).
		if (last !== undefined) return { head, device: last.device };
		if (filed?.device !== undefined || head === LOG_START) return filed ?? { head };
		// A head file from before it named the device: the slot that ends the history, the one starting last below the
		// head (its name only read for each slot; a slot created since is past the head and left out).
		let start: Seq | undefined;
		for (const name of await this.#names(context, sessionId, "slots")) {
			const match = SLOT_NAME.exec(name);
			const after = match === null ? undefined : Number(match[1]);
			if (after !== undefined && after < head && (start === undefined || after > start)) start = after;
		}
		const end = start === undefined ? undefined : await this.#slot(sessionId, start, context);
		return end?.to === head ? { head, device: end.device } : { head };
	}

	/**
	 * What the session's head file holds; `undefined` before its first slot, or for a file this code did not write (the
	 * chain from the start finds the head then). A device or time of another shape is left out.
	 */
	async #headFile(sessionId: string, context: Context): Promise<HeadFile | undefined> {
		const bytes = await this.#read(context, sessionId, "head.json");
		if (bytes === undefined) return undefined;
		let parsed: unknown;
		try {
			parsed = JSON.parse(new TextDecoder().decode(bytes));
		} catch {
			return undefined;
		}
		if (typeof parsed !== "object" || parsed === null) return undefined;
		const { head, device, at } = parsed as { head?: unknown; device?: unknown; at?: unknown };
		if (typeof head !== "number" || !Number.isSafeInteger(head) || head < 0) return undefined;
		return {
			head,
			...(typeof device === "string" ? { device } : {}),
			...(typeof at === "number" && typeof device === "string" ? { at } : {}),
		};
	}

	/** Where the chain of slots from `at` ends, and its last slot past `at` (none when nothing follows `at`). */
	async #chainEnd(sessionId: string, at: Seq, context: Context): Promise<{ head: Seq; last?: BatchInfo }> {
		let last: BatchInfo | undefined;
		for (let next = await this.#slot(sessionId, at, context); next !== undefined; ) {
			last = next;
			next = await this.#slot(sessionId, next.to, context);
		}
		return { head: last?.to ?? at, ...(last === undefined ? {} : { last }) };
	}

	/**
	 * Makes the session's directories and flushes their names and the session's. Run while the head file is missing,
	 * not while the directories are: after a crash between the creates and the flushes they exist, maybe only in memory.
	 */
	async #makeDirectories(sessionId: string, context: Context): Promise<void> {
		// The root is never made: missing (a drive or share not connected), the write fails rather than going to the
		// disk below where it would be mounted.
		unwrap(await this.#fs.listDir(this.#root, context));
		for (const directory of ["slots", "batches"]) {
			const path = await this.#path(context, sessionId, directory);
			unwrap(await this.#fs.createDir(path, { recursive: true }, context));
		}
		unwrap(await this.#fs.flushDir(await this.#path(context, sessionId), context));
		unwrap(await this.#fs.flushDir(this.#root, context));
	}

	async getBatch(sessionId: string, after: Seq, context: Context): Promise<SyncBody | undefined> {
		const slot = await this.#slot(sessionId, after, context);
		if (slot === undefined || slot.folded) return undefined;
		return this.#stream(context, sessionId, "batches", `${pad(after)}.batch`);
	}

	getSnapshot(sessionId: string, to: Seq, context: Context): Promise<SyncBody | undefined> {
		return this.#stream(context, sessionId, "snapshots", `${pad(to)}.batch`);
	}

	putSnapshot(sessionId: string, to: Seq, body: SyncBody, context: Context): Promise<void> {
		return this.#queued(sessionId, async () => {
			// Made at each snapshot, not with the session's other directories: snapshots are rare, and a session written
			// before those were made once has none. Its session's directory must be there: neither it nor the root is made.
			unwrap(await this.#fs.listDir(await this.#path(context, sessionId), context));
			unwrap(
				await this.#fs.createDir(await this.#path(context, sessionId, "snapshots"), { recursive: true }, context),
			);
			unwrap(await this.#fs.flushDir(await this.#path(context, sessionId), context));
			await this.#write(sessionId, ["snapshots"], `${pad(to)}.batch`, body, context);
		});
	}

	foldBatches(sessionId: string, afters: readonly Seq[], context: Context): Promise<void> {
		return this.#queued(sessionId, () => this.#fold(sessionId, afters, context));
	}

	/** `foldBatches` once no other write of the session is under way. */
	async #fold(sessionId: string, afters: readonly Seq[], context: Context): Promise<void> {
		for (const after of afters) {
			const slot = await this.#slot(sessionId, after, context);
			if (slot === undefined || slot.folded) continue;
			const folded: BatchInfo = { ...slot, folded: true };
			await this.#write(
				sessionId,
				["slots"],
				`${pad(after)}.json`,
				once(new TextEncoder().encode(JSON.stringify(folded))),
				context,
			);
			const body = await this.#path(context, sessionId, "batches", `${pad(after)}.batch`);
			unwrap(await this.#fs.remove(body, { force: true }, context));
		}
	}

	deleteSnapshots(sessionId: string, snapshots: readonly Seq[], context: Context): Promise<void> {
		return this.#queued(sessionId, async () => {
			for (const to of snapshots) {
				const path = await this.#path(context, sessionId, "snapshots", `${pad(to)}.batch`);
				unwrap(await this.#fs.remove(path, { force: true }, context));
			}
		});
	}

	async list(sessionId: string, context: Context): Promise<RemoteListing> {
		const batches: BatchInfo[] = [];
		for (const name of await this.#names(context, sessionId, "slots")) {
			const match = SLOT_NAME.exec(name);
			if (match === null) continue;
			const slot = await this.#slot(sessionId, Number(match[1]), context);
			if (slot !== undefined) batches.push(slot);
		}
		const snapshots: Seq[] = [];
		for (const name of await this.#names(context, sessionId, "snapshots")) {
			const match = SNAPSHOT_NAME.exec(name);
			if (match !== null) snapshots.push(Number(match[1]));
		}
		return { batches, snapshots };
	}

	/** Every session, every time: a directory keeps no change order. */
	async sessions(_cursor: string | undefined, context: Context): Promise<SessionChanges> {
		const result = await this.#fs.listDir(this.#root, context);
		const names = isNotFound(result)
			? []
			: unwrap(result)
					.filter((info) => info.kind === "directory" && SESSION_ID.test(info.name))
					.map((info) => info.name)
					.sort();
		const sessions = [];
		for (const id of names) {
			const { head, device, at } = await this.#head(id, context);
			sessions.push({
				id,
				head,
				meta: await this.getMeta(id, context),
				...(device === undefined ? {} : { headDevice: device }),
				...(at === undefined ? {} : { headAt: at }),
			});
		}
		return { sessions, cursor: "", more: false };
	}

	putMeta(sessionId: string, meta: JsonObject, context: Context): Promise<void> {
		const body = once(new TextEncoder().encode(JSON.stringify(meta)));
		return this.#queued(sessionId, async () => {
			// A description may come before the session's first slot.
			if ((await this.#headFile(sessionId, context)) === undefined) await this.#makeDirectories(sessionId, context);
			await this.#write(sessionId, [], "meta.json", body, context);
		});
	}

	async getMeta(sessionId: string, context: Context): Promise<JsonObject | undefined> {
		const bytes = await this.#read(context, sessionId, "meta.json");
		return bytes === undefined ? undefined : (JSON.parse(new TextDecoder().decode(bytes)) as JsonObject);
	}

	async #slot(sessionId: string, after: Seq, context: Context): Promise<BatchInfo | undefined> {
		const bytes = await this.#read(context, sessionId, "slots", `${pad(after)}.json`);
		return bytes === undefined ? undefined : (JSON.parse(new TextDecoder().decode(bytes)) as BatchInfo);
	}

	async #names(context: Context, sessionId: string, ...parts: string[]): Promise<string[]> {
		const result = await this.#fs.listDir(await this.#path(context, sessionId, ...parts), context);
		if (isNotFound(result)) return [];
		return unwrap(result).map((info) => info.name);
	}

	async #read(context: Context, sessionId: string, ...parts: string[]): Promise<Uint8Array | undefined> {
		const result = await this.#fs.readBinaryFile(await this.#path(context, sessionId, ...parts), context);
		if (isNotFound(result)) return undefined;
		return unwrap(result);
	}

	/** A body streamed back from its file, a chunk at a time; undefined when the file is missing. */
	async #stream(context: Context, sessionId: string, ...parts: string[]): Promise<SyncBody | undefined> {
		const opened = await this.#fs.openBinaryReader(
			await this.#path(context, sessionId, ...parts),
			undefined,
			context,
		);
		if (isNotFound(opened)) return undefined;
		return readerBody(unwrap(opened), context);
	}

	/**
	 * Write a body through a temporary file, flushed to disk, a rename and a flush of its directory, so a reader never
	 * sees half a file and a renamed file keeps its name and content after a power loss; the body is appended chunk by
	 * chunk as it streams. The directory exists (`#makeDirectories`).
	 */
	async #write(
		sessionId: string,
		directory: readonly string[],
		name: string,
		body: SyncBody,
		context: Context,
	): Promise<void> {
		const path = await this.#path(context, sessionId, ...directory, name);
		const temporary = await this.#path(context, sessionId, ...directory, `${name}.tmp`);
		unwrap(await this.#fs.writeFile(temporary, new Uint8Array(), context));
		try {
			for await (const chunk of body) unwrap(await this.#fs.appendFile(temporary, chunk, context));
			unwrap(await this.#fs.flushFile(temporary, context));
		} catch (error) {
			await this.#fs.remove(temporary, { force: true }, context);
			throw error;
		}
		unwrap(await this.#fs.renameFile(temporary, path, context));
		unwrap(await this.#fs.flushDir(await this.#path(context, sessionId, ...directory), context));
	}

	async #path(context: Context, sessionId: string, ...parts: string[]): Promise<string> {
		return unwrap(await this.#fs.joinPath([this.#root, checkSessionId(sessionId), ...parts], context));
	}
}

/**
 * An open file as a body, a chunk at a time, closed at its end, on a failed read, or on `return()`. Not an async
 * generator: its `finally` runs only once started, and a file left to garbage collection is an uncaught error on Node 26.
 */
function readerBody(reader: SyncFileReader, context: Context): SyncBody {
	let offset = 0;
	let closing: Promise<void> | undefined;
	const close = async (): Promise<IteratorReturnResult<undefined>> => {
		closing ??= reader.close(context);
		await closing;
		return { done: true, value: undefined };
	};
	const body: AsyncIterableIterator<Uint8Array, undefined> = {
		async next() {
			if (closing !== undefined) return close();
			let chunk: Uint8Array;
			try {
				chunk = unwrap(await reader.read(offset, READ_CHUNK, context));
			} catch (error) {
				await close();
				throw error;
			}
			if (chunk.length === 0) return close();
			offset += chunk.length;
			return { done: false, value: chunk };
		},
		return: close,
		[Symbol.asyncIterator]: () => body,
	};
	return body;
}
