// The sync state a host keeps for each copy (`SyncStateStore`) in a directory: one small JSON file per session.

import type { Context } from "../context/index.ts";
import type { SyncState, SyncStateStore } from "./client.ts";
import { isNotFound, type SyncFileSystem, unwrap } from "./files.ts";
import { checkSessionId } from "./filesystem.ts";
import type { Seq } from "./remote.ts";

/**
 * Sync state in a directory, one JSON file per session, replaced through a temporary file flushed to disk, a rename
 * and a flush of the directory. Losing the directory loses nothing that matters: a copy without commits of its own
 * takes the remote's head, and one with commits finds out by uploading. So a file it cannot read (torn by a power
 * loss) reads as lost too.
 */
export class FileSyncStateStore implements SyncStateStore {
	readonly #fs: SyncFileSystem;
	readonly #directory: string;

	constructor(fs: SyncFileSystem, directory: string) {
		this.#fs = fs;
		this.#directory = directory;
	}

	async get(sessionId: string, context: Context): Promise<SyncState | undefined> {
		const result = await this.#fs.readTextFile(await this.#path(sessionId, ".json", context), context);
		if (isNotFound(result)) return undefined;
		return stateOf(unwrap(result));
	}

	async set(sessionId: string, state: SyncState, context: Context): Promise<void> {
		unwrap(await this.#fs.createDir(this.#directory, { recursive: true }, context));
		const path = await this.#path(sessionId, ".json", context);
		const temporary = await this.#path(sessionId, ".json.tmp", context);
		unwrap(await this.#fs.writeFile(temporary, JSON.stringify(state), context));
		// Renamed before its content reached the disk, a power loss could leave the file empty under its name.
		unwrap(await this.#fs.flushFile(temporary, context));
		unwrap(await this.#fs.renameFile(temporary, path, context));
		// The new name reaches the disk with its directory: a power loss could undo the rename otherwise.
		unwrap(await this.#fs.flushDir(this.#directory, context));
	}

	/** Forget a session, as when the remote lost it (`remote_empty`) or its copy is deleted. */
	async delete(sessionId: string, context: Context): Promise<void> {
		unwrap(await this.#fs.remove(await this.#path(sessionId, ".json", context), { force: true }, context));
	}

	async #path(sessionId: string, suffix: string, context: Context): Promise<string> {
		return unwrap(await this.#fs.joinPath([this.#directory, `${checkSessionId(sessionId)}${suffix}`], context));
	}
}

/**
 * The state a file holds, or `undefined` for one it could not have written (a trust boundary: a file on disk, torn by
 * a power loss or edited by hand). Reading it as lost is safe (see `FileSyncStateStore`); throwing stopped every upload
 * of the session for good.
 */
function stateOf(text: string): SyncState | undefined {
	let stored: unknown;
	try {
		stored = JSON.parse(text);
	} catch {
		return undefined;
	}
	if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return undefined;
	const { syncedHead, syncedHash, pulling } = stored as {
		readonly syncedHead?: unknown;
		readonly syncedHash?: unknown;
		readonly pulling?: unknown;
	};
	if (!isSeqOrAbsent(syncedHead) || !isSeqOrAbsent(pulling)) return undefined;
	if (syncedHash !== undefined && typeof syncedHash !== "string") return undefined;
	return {
		...(syncedHead === undefined ? {} : { syncedHead }),
		...(syncedHash === undefined ? {} : { syncedHash }),
		...(pulling === undefined ? {} : { pulling }),
	};
}

/** Whether `value` is a sequence or missing. */
function isSeqOrAbsent(value: unknown): value is Seq | undefined {
	return value === undefined || (Number.isSafeInteger(value) && (value as number) >= 0);
}
