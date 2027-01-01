// Which files of this computer a published package may be read with (`packageReach`): its own, and those of the packages
// its author has installed, which it imports by name (`isPackageName`), so that their `exports` decide. What builds it for
// the sandbox (`contract-files.ts`) and what reads its types (`type-shapes.ts`) both ask here, so an import, a type's too,
// ends at the same files for both: the package may be anybody's, and what it reads can end up in what the check prints.

import { existsSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join, sep } from "node:path";

/** Whether the file at a path (absolute) is one the package may be read with; one that isn't there is. */
export type Reach = (path: string) => boolean;

/** The reach of the package at `root` (its real path), by what is installed for it now. */
export function packageReach(root: string): Reach {
	const { modules, linked } = installedFor(root);
	return (path) => {
		const file = real(path);
		if (file === undefined || isIn(root, file)) return true;
		if (modules.some((dir) => isIn(dir, file))) return !file.includes(CACHE);
		return linked.some((dir) => isIn(dir, file) && !HIDDEN.test(file.slice(dir.length)));
	};
}

/** Whether an import says a package by its name, or a file in one, and no path: one may lead past a package's `exports`. */
export function isPackageName(specifier: string): boolean {
	return !/^(?:[./\\]|[a-z]:|file:)|[/\\]\.\.(?:[/\\]|$)/i.test(specifier);
}

/** Whether `path` is in the folder `dir`, or is it. */
export const isIn = (dir: string, path: string): boolean => path === dir || path.startsWith(dir + sep);

/** In a path below a linked folder, which is somebody's working folder (`.env`, `.git`): no package has such files. */
const HIDDEN = /[/\\]\./;

/** In a path: what tools keep beside the installed packages, other published versions too (`published-version.ts`). */
const CACHE = `${sep}node_modules${sep}.cache${sep}`;

/**
 * The folders of what is installed for the package at `root`: each `node_modules` above it (`modules`), and where their
 * links lead (`linked`: a workspace's packages, a checkout of Pi Roam), with what is installed for those. Its own
 * `node_modules` came with it, so a link in there leads nowhere.
 */
function installedFor(root: string): { readonly modules: readonly string[]; readonly linked: readonly string[] } {
	const modules: string[] = [];
	const linked: string[] = [];
	const looked = new Set<string>();
	const above = [dirname(root)];
	for (let from = above.pop(); from !== undefined; from = above.pop())
		for (let at = from; !looked.has(at); at = dirname(at)) {
			looked.add(at);
			const folder = join(at, "node_modules");
			if (!existsSync(folder)) continue;
			modules.push(real(folder)!);
			for (const link of linksIn(folder)) {
				const target = real(link);
				if (target === undefined || [...modules, ...linked].some((dir) => isIn(dir, target))) continue;
				linked.push(target);
				above.push(target);
			}
		}
	return { modules, linked };
}

/** The packages in `folder`, a `node_modules`, that are links, those with a scope too. */
function linksIn(folder: string): readonly string[] {
	return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
		const path = join(folder, entry.name);
		if (entry.isSymbolicLink()) return [path];
		return entry.isDirectory() && entry.name.startsWith("@") ? linksIn(path) : [];
	});
}

/** Where the file or folder at `path` is, its links followed; none where there is none. */
function real(path: string): string | undefined {
	try {
		return realpathSync.native(path);
	} catch {
		return undefined;
	}
}
