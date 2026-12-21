// Where a file mention goes on the page: a file's the File pane in the session's area at the subject's own
// spot, as its pending tab (the next file opened takes its place until the person keeps it), a folder's chip (its label
// ends in a slash, also an answer's path the path reader found a folder) the Files pane there (`OpenAt`'s `side`: the
// pane's token with the subject's machine and path, whose piece `<machine>/<names…>` a checked subject gives as it
// is); the place a folder's chip adds to where the composer's sources look (`folderScope`) and what an item names
// across those places (`fileKey`); the full path of a search's entry, built so its subject checks; and the `@` path
// completion's reading of a query (whether it names a path, the folder of its step) and how a path is said (relative
// in the working folder, `~/…` in home, else full; in a path's step `~/…` only after `~/`). A path is said with `/`
// between its names on either system (`C:/Users/anna/`): it is what the person types, Windows reads it too, and a
// folder's says so with its last slash (the chip spec); a typed Windows path may use `\` too.
// Page only (`/v1/web`'s and the mentions plugin's page types).

import {
	appendedPath,
	isFullPath,
	lastSeparator,
	pathBelow,
	pathParts,
	resolvedPath,
} from "@earendil-works/pi-roam/v1";
import type { MentionScope, MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import type { OpenAt } from "@earendil-works/pi-roam/v1/web/mentions";
import { FilePane, FilesPane } from "./contract.web.ts";
import type { FileSubject } from "./file-mention.ts";

/**
 * Where a click on a mention of `subject` labelled `label` goes, in the session's area at it: a folder's (its label
 * ends in a slash) the Files pane, any other the File pane's pending tab.
 */
export function fileOpenAt({ machine, path }: FileSubject, label: string): OpenAt {
	return label.endsWith("/")
		? { kind: "side", show: (side) => side.open(FilesPane, { spot: { machine, path } }) }
		: { kind: "side", show: (side) => side.open(FilePane, { machine, path }, PENDING) };
}

/** A file opens as the area's pending tab. */
const PENDING = { pending: true } as const;

/** Words `written` as a folder's mention is labelled: with a slash at their end (`fileOpenAt` reads it). */
export function folderLabel(written: string): string {
	return written.endsWith("/") ? written : `${written}/`;
}

/**
 * The place a folder's chip adds (a folder's label ends in a slash, `label`): its folder on its machine, in the
 * composer's workspace; a file's chip adds none.
 */
export function folderScope(subject: FileSubject, label: string, where: MentionWhere): MentionScope | undefined {
	if (!label.endsWith("/")) return undefined;
	// A checked subject's path is a full path (`FileSubject`), as a location's folder is.
	return { workspace: where.workspace, location: { machine: subject.machine, folder: subject.path } };
}

/**
 * What an item names, as the scopes' items are told apart: its machine and path (a machine's id holds no whitespace,
 * `FileSubject`, so the space between them is unambiguous).
 */
export function fileKey({ machine, path }: FileSubject): string {
	return `${machine} ${path}`;
}

/**
 * Relative path `relative` (a listing's or a search's: `/`-separated, `\` too on Windows) below full folder `folder`,
 * as a full path by the folder's rules (`appendedPath`: a POSIX folder's `C:\x` stays a name), its `.` and `..`
 * resolved.
 */
export function filePath(folder: string, relative: string): string {
	// The folders paths are read in (home, a working folder, a listed one, a typed full one) are full.
	return appendedPath(folder, relative)!;
}

/**
 * Whether `query` (what follows `@`) names a path, so the source completes it one folder at a time instead of
 * searching: it is full (`/…`, `C:\…`), starts with `~/` or `../`, or holds a `/`.
 */
export function isPathQuery(query: string): boolean {
	return isFullPath(query) || query.startsWith("~/") || query.startsWith("../") || query.includes("/");
}

/**
 * Path-shaped `query` split at its last separator (`lastSeparator`: by its own rules when it is full, else by those of
 * the folder it is read in, `home` for `~/…`, else `start`, the working folder; never inside a root, a share's whole):
 * the folder it names, full (a full one as it is, `~/…` in `home`, any other in `start`), the start of a name after it
 * (`prefix`), and the query up to that separator as typed (`typed`, ending in one separator: a share's root typed
 * without its last one gets it), which a folder picked continues.
 */
export function pathStep(
	query: string,
	home: string,
	start: string,
): { readonly folder: string; readonly prefix: string; readonly typed: string } {
	const cut = lastSeparator(query, isFullPath(query) ? query : query.startsWith("~/") ? home : start) + 1;
	const upTo = query.slice(0, cut);
	const typed = cut > 0 && !SEPARATOR_LAST.test(upTo) ? `${upTo}\\` : upTo;
	const folder = isFullPath(typed)
		? resolvedPath(typed, "")!
		: typed.startsWith("~/")
			? filePath(home, typed.slice(2))
			: filePath(start, typed);
	return { folder, prefix: query.slice(cut), typed };
}

/** A text's last character a separator of either system. */
const SEPARATOR_LAST = /[\\/]$/;

/**
 * How full path `path` shows and is said (`@<label>`): relative below the working folder `start`, `~/…` below `home`
 * (`~` for home itself; never when home is a root, which would say every path so, nor without one), else full, its
 * names split by `/` on either system. Both folders are taken normalized (`/work/` and `/a/./b` as `/work` and `/a/b`).
 */
export function pathLabel(path: string, start: string | undefined, home: string | undefined): string {
	const working = start === undefined ? undefined : pathBelow(start, path);
	if (working !== undefined && working.length > 0) return working.join("/");
	const below = home === undefined || pathParts(home)?.names.length === 0 ? undefined : pathBelow(home, path);
	if (below !== undefined) return below.length === 0 ? "~" : `~/${below.join("/")}`;
	return pathParts(path)?.rules.system === "windows" ? path.replaceAll("\\", "/") : path;
}

/**
 * How full path `path` shows in a path's step whose query was typed `typed` (up to its last `/`): as `pathLabel` says
 * it below `start`, but `~/…` only where the person typed `~/` (`@/Users/` lists `/Users/anna/`, not `~/`).
 */
export function stepLabel(path: string, typed: string, start: string, home: string): string {
	return pathLabel(path, start, typed.startsWith("~/") ? home : undefined);
}
