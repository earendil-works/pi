// The one minting point of a placed folder (`FolderPath`): a path as a person, an agent or a program typed it, placed by
// the machine it is on through that machine's environment (`ExecutionEnv.canonicalPath`: its realpath, links resolved,
// the on-disk case and long names on Windows, the on-disk Unicode form on macOS), a folder there, joined as its system
// joins one. Every path p4 stores or compares goes through it first, so two spellings of one folder never meet and
// equality is `===`; a path is never `.normalize()`d here or anywhere: the machine's spelling is the only one.

import type { Context } from "@earendil-works/chord/context";
import { type ExecutionEnv, FileError, type Result } from "@earendil-works/pi-durable/env";
import { isFullPath } from "./api/v1/shared/full-paths.ts";
import { type FolderPath, mintedFolder } from "./api/v1/shared/ids.ts";

/**
 * Typed full path `path` as its machine (`env`'s) spells the folder it names: refused `invalid` when it is no full
 * path, as the machine refuses it when missing (`not_found`) or unreadable, `not_directory` when it names no folder.
 */
export async function placedFolder(
	env: ExecutionEnv,
	path: string,
	context: Context,
): Promise<Result<FolderPath, FileError>> {
	if (!isFullPath(path)) return refused("invalid", `${path} is no full path`, path);
	const real = await env.canonicalPath(path, context);
	if (!real.ok) return real;
	const info = await env.fileInfo(real.value, context);
	if (!info.ok) return info;
	if (info.value.kind !== "directory") return refused("not_directory", `${path} is no folder`, path);
	const folder = mintedFolder(real.value);
	// A machine answering no full path for a realpath (a `\\?\` prefix kept) is a machine's bug, said as such.
	if (folder === undefined) return refused("invalid", `the machine spelled ${path} as ${real.value}`, path);
	return { ok: true, value: folder };
}

/** A refusal of `path` with `code`. */
function refused(code: FileError["code"], message: string, path: string): Result<FolderPath, FileError> {
	return { ok: false, error: new FileError(code, `placing a folder: ${message}`, path) };
}
