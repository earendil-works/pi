// What a file watcher's targets cover (decision "One file watcher: changed is what differs from what runs"): a tree is a
// directory and everything under it but what lies in `node_modules` or `.git`; a directory alone is itself and its own
// entries. Paths are absolute and normalized, as the watcher's are, so they are compared as text.

import { sep } from "node:path";

/**
 * What a scan covers: a tree (a directory and everything under it), or a directory's own entries; a directory target
 * naming a file is that entry alone (a rescan's part).
 */
export type ScanTarget = { readonly kind: "tree" | "directory"; readonly path: string };

/** The directories never listed in a tree: dependencies change by an install, a repository's metadata is no code. */
export const IGNORED: ReadonlySet<string> = new Set(["node_modules", ".git"]);

/** How many links a path's resolution follows before it counts as a loop (Linux's limit before `ELOOP`). */
export const MAX_LINK_HOPS = 40;

/** The key of a target in a map: its kind and path. */
export function targetKey(target: ScanTarget): string {
	return `${target.kind}:${target.path}`;
}

/**
 * Whether `target` covers `path`: a tree its directory and everything under it but ignored ones; a directory itself and
 * its own entries.
 */
export function covers(target: ScanTarget, path: string): boolean {
	if (path === target.path) return true;
	if (!under(target.path, path)) return false;
	const rest = path.slice(prefix(target.path).length);
	return target.kind === "directory" ? !rest.includes(sep) : !ignored(rest);
}

/** Whether `path` lies under directory `dir`. */
export function under(dir: string, path: string): boolean {
	return path.length > dir.length && path.startsWith(prefix(dir));
}

/** `name` in directory `dir`, without `node:path`'s normalizing (the watcher's paths are normalized). */
export function joinPath(dir: string, name: string): string {
	return `${prefix(dir)}${name}`;
}

/**
 * Whether `path` (absolute, or relative to a tree) is or lies under a directory never watched (`node_modules`, `.git`):
 * one of its parts names one.
 */
export function ignored(path: string): boolean {
	const parts = `${sep}${path}${sep}`;
	for (const name of IGNORED) if (parts.includes(`${sep}${name}${sep}`)) return true;
	return false;
}

/** Whether two sets of names hold the same members. */
export function sameSet<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): boolean {
	if (a.size !== b.size) return false;
	for (const each of a) if (!b.has(each)) return false;
	return true;
}

/** `dir` with a separator at its end (a root such as `/` has one). */
function prefix(dir: string): string {
	return dir.endsWith(sep) ? dir : `${dir}${sep}`;
}
