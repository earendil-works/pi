// `flushDir` for code on Node's `fs` (#12683), the operation Durable's `FileSystem.flushDir` is: a file's name lives in
// its directory, which reaches the disk only when that directory is flushed. A file's own sync puts its content on
// disk, not its name: a power loss or an OS crash right after a create or a rename can lose the name otherwise.

import { constants } from "node:fs";
import { type FileHandle, open, stat } from "node:fs/promises";

/**
 * Flushes directory `path`'s list of names to disk: a file just created, renamed or linked in it survives a power loss
 * or an OS crash once this resolves.
 */
export async function flushDir(path: string): Promise<void> {
	const directory = await openDirectory(path);
	try {
		await directory.sync();
	} finally {
		await directory.close();
	}
}

/** Opens directory `path` to flush it; anything else fails with `ENOTDIR`, as Durable's `flushDir` answers. */
async function openDirectory(path: string): Promise<FileHandle> {
	// POSIX opens a directory read-only only; O_DIRECTORY refuses anything else at the open itself (a FIFO would block).
	if (process.platform !== "win32") return open(path, constants.O_RDONLY | constants.O_DIRECTORY);
	// Windows flushes a handle only with write access, and opens a file that way too: the kind checked first, and again
	// on the handle, as the path may have changed since.
	if (!(await stat(path)).isDirectory()) throw notDirectory(path);
	const directory = await open(path, "r+");
	try {
		if ((await directory.stat()).isDirectory()) return directory;
	} catch (error) {
		await directory.close();
		throw error;
	}
	await directory.close();
	throw notDirectory(path);
}

/** Node's error for a path that is no directory. */
function notDirectory(path: string): NodeJS.ErrnoException {
	return Object.assign(new Error(`ENOTDIR: not a directory, open '${path}'`), { code: "ENOTDIR", path });
}
