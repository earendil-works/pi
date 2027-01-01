// Which files of this computer a published package may be read with (`packageReach`): its own, and those of the packages
// its author has installed, which it may import by name. What builds it for the sandbox (`contract-files.ts`) and what
// reads its types (`type-shapes.ts`) both ask here, so an import, a type's too, ends at the same files for both: the
// package may be anybody's, and what it reads can end up in what the check prints.

import { existsSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join, sep } from "node:path";

/** Whether the file at a path (absolute) is one the package may be read with; one that isn't there is. */
export type Reach = (path: string) => boolean;

/** The reach of the package at `root` (its real path), by what is installed for it now. */
export function packageReach(root: string): Reach {
	const installed = installedFor(root);
	return (path) => {
		const file = real(path);
		if (file === undefined || isIn(root, file)) return true;
		return !file.includes(CACHE) && installed.some((dir) => isIn(dir, file));
	};
}

/** In a path: what tools keep beside the installed packages, other published versions too (`published-version.ts`). */
const CACHE = `${sep}node_modules${sep}.cache${sep}`;

/**
 * The folders of what is installed for the package at `root`: each `node_modules` above it, and where their links lead (a
 * workspace's packages, a checkout of Pi Roam), with what is installed for those. Its own `node_modules` came with it, so
 * a link in there leads nowhere.
 */
function installedFor(root: string): readonly string[] {
	const folders: string[] = [];
	const looked = new Set<string>();
	const above = [dirname(root)];
	for (let from = above.pop(); from !== undefined; from = above.pop())
		for (let at = from; !looked.has(at); at = dirname(at)) {
			looked.add(at);
			const modules = join(at, "node_modules");
			if (!existsSync(modules)) continue;
			folders.push(real(modules)!);
			for (const link of linksIn(modules)) {
				const target = real(link);
				if (target === undefined || folders.some((dir) => isIn(dir, target))) continue;
				folders.push(target);
				above.push(target);
			}
		}
	return folders;
}

/** The packages in `modules`, a `node_modules`, that are links, those with a scope too. */
function linksIn(modules: string): readonly string[] {
	return readdirSync(modules, { withFileTypes: true }).flatMap((entry) => {
		const path = join(modules, entry.name);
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

const isIn = (dir: string, path: string): boolean => path === dir || path.startsWith(dir + sep);
