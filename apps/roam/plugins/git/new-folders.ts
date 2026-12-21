// The folders a range made, found from its changed files (`newFolderCandidates`, `grouped`): a folder that held nothing
// before the range holds only added files, so the candidates are the folders with at least `NEW_FOLDER_FILES` added
// files and no other change under them; the backend asks the tree before the range which of them existed, and the
// topmost new ones stand for their files (`grouped`). Pure paths in, values out, so each step is tested on its own.

import { type ChangedFile, NEW_FOLDER_FILES, type NewFolder } from "@earendil-works/pi-roam/v1/vcs";

/**
 * The folders under `within` (`undefined`: the repository's root) holding at least `NEW_FOLDER_FILES` of `files`, all
 * of them added, by depth (index 0: the folders one level below `within`), each with its count of files.
 */
export function newFolderCandidates(
	files: readonly ChangedFile[],
	within: string | undefined,
): ReadonlyMap<string, number>[] {
	const added = new Map<string, number>();
	const touched = new Set<string>();
	const skip = within === undefined ? 0 : within.split("/").length;
	for (const file of files) {
		// machine-paths: a repository's own `/`-separated path (git's form on every system), never a machine's.
		const parts = file.path.split("/");
		// The file's own name is no folder; the folders down to `within` are the range's root here.
		for (let depth = skip + 1; depth < parts.length; depth++) {
			const folder = parts.slice(0, depth).join("/");
			if (file.status === "added") added.set(folder, (added.get(folder) ?? 0) + 1);
			else touched.add(folder);
		}
	}
	const byDepth: Map<string, number>[] = [];
	for (const [folder, count] of added) {
		if (count < NEW_FOLDER_FILES || touched.has(folder)) continue;
		// machine-paths: a repository's own `/`-separated path, as above.
		const depth = folder.split("/").length - skip - 1;
		while (byDepth.length <= depth) byDepth.push(new Map());
		byDepth[depth]!.set(folder, count);
	}
	return byDepth;
}

/**
 * `folders` with each one whose files are all in one folder inside it replaced by the innermost such folder of the
 * candidates `byDepth` (`newFolderCandidates`): `eval/` holding only `eval/run/` shows as `eval/run/`, one entry where
 * opening `eval/` would show nothing else.
 */
export function innermostOf(
	folders: ReadonlyMap<string, number>,
	byDepth: readonly ReadonlyMap<string, number>[],
): ReadonlyMap<string, number> {
	const result = new Map<string, number>();
	for (const [folder, count] of folders) {
		let inner = folder;
		// machine-paths: a repository's own `/`-separated path (git's form on every system), never a machine's.
		for (const candidates of byDepth)
			for (const [path, files] of candidates)
				if (files === count && path.length > inner.length && path.startsWith(`${inner}/`)) inner = path;
		result.set(inner, count);
	}
	return result;
}

/** `files` with those under a folder of `folders` left out, and the folders as entries, both in path order. */
export function grouped(
	files: readonly ChangedFile[],
	folders: ReadonlyMap<string, number>,
): { readonly files: ChangedFile[]; readonly folders: NewFolder[] } {
	const kept = files.filter((file) => !underAny(file.path, folders));
	const entries = [...folders].map(([path, count]): NewFolder => ({ path, files: count }));
	return { files: kept, folders: entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)) };
}

/** Whether `path` is under one of `folders`. */
export function underAny(path: string, folders: ReadonlyMap<string, number> | ReadonlySet<string>): boolean {
	for (let at = path.indexOf("/"); at !== -1; at = path.indexOf("/", at + 1))
		if (folders.has(path.slice(0, at))) return true;
	return false;
}
