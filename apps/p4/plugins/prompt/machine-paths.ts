// Reading a machine's paths on the server, for the lists of what a location holds (`agents-files-found.ts`,
// `skills-found.ts`): only an absence (not found, no folder, no permission) means "nothing there"; any other failure
// (a lost connection) is the machine's and fails the whole look, so a machine that can't answer never shows as one
// with less on it. And a folder's ancestors, each a full path as the machine writes it.

import type { Context } from "@earendil-works/p4/v1";
import type { ExecutionEnv, FileError, Result } from "@earendil-works/p4/v1/server";

/** What says a path isn't there to look at: every other failure is the machine's. */
const ABSENT: ReadonlySet<FileError["code"]> = new Set(["not_found", "not_directory", "permission_denied"]);

/** `result`'s value; `undefined` for an absence (`ABSENT`); any other failure thrown. */
export function present<T>(result: Result<T, FileError>): T | undefined {
	if (result.ok) return result.value;
	if (ABSENT.has(result.error.code)) return undefined;
	throw result.error;
}

/** `result`'s value; any failure thrown (a path that can't even be formed means the machine can't answer). */
export function answered<T>(result: Result<T, FileError>): T {
	if (result.ok) return result.value;
	throw result.error;
}

/** `folder` and every folder above it, from the root down to `folder`, each a full path as the machine writes it. */
export async function fromRoot(fs: ExecutionEnv, folder: string, context: Context): Promise<readonly string[]> {
	const folders = [folder];
	for (;;) {
		const parent = answered(await fs.joinPath([folders[0]!, ".."], context));
		if (parent === folders[0]) return folders;
		folders.unshift(parent);
	}
}
