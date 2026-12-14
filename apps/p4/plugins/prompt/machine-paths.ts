// Reading a machine's paths on the server, for the lists of what a location holds (`agents-files-found.ts`,
// `skills-found.ts`, `templates-found.ts`): only an absence (not found, no folder, no permission) means "nothing
// there"; any other failure (a lost connection) is the machine's and fails the whole look, so a machine that can't
// answer never shows as one with less on it. A folder's entries, in name order, each of the kind it is through a link
// (a link with its target, for a watch to cover);
// and a folder's ancestors, each a full path as the machine writes it.

import type { Context } from "@earendil-works/p4/v1";
import type { ExecutionEnv, FileError, Result } from "@earendil-works/p4/v1/server";

/** Where to look: the location's machine, its home and the working folder, both full paths. */
export type Where = { readonly env: ExecutionEnv; readonly home: string; readonly folder: string };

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

/** A folder's entry, as the machine lists it. */
type Entry = Extract<Awaited<ReturnType<ExecutionEnv["fileInfo"]>>, { ok: true }>["value"];

/**
 * A folder's entry: its name, its full path, its kind through a link (`undefined`: a broken link), and for a link its
 * target's full path (`real`), which a watch of the folder doesn't see.
 */
export type Listed = {
	readonly name: string;
	readonly path: string;
	readonly kind: Entry["kind"] | undefined;
	readonly real?: string;
};

/** `dir`'s entries in name order, so the same files give the same list; `undefined` when `dir` isn't there. */
export async function entriesOf(
	env: ExecutionEnv,
	dir: string,
	context: Context,
): Promise<readonly Listed[] | undefined> {
	const listed = present(await env.listDir(dir, context));
	if (listed === undefined) return undefined;
	const entries = listed.toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
	return Promise.all(entries.map((entry) => listedOf(env, entry, context)));
}

/** An entry as listed: its kind through a link (a file, a folder, or `undefined`: a broken link), a link's target. */
async function listedOf(env: ExecutionEnv, entry: Entry, context: Context): Promise<Listed> {
	const { name, path } = entry;
	if (entry.kind !== "symlink") return { name, path, kind: entry.kind };
	// Resolved first: `fileInfo` doesn't follow a link.
	const real = present(await env.canonicalPath(path, context));
	if (real === undefined) return { name, path, kind: undefined };
	return { name, path, kind: present(await env.fileInfo(real, context))?.kind, real };
}

/** `path`'s parts, by either separator (a Windows machine writes `\`). */
export function pathParts(path: string): readonly string[] {
	return path.split(/[\\/]/);
}
