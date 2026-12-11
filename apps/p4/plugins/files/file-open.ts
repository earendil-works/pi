// Where a file mention goes on the page (ERNDL-710): the File pane in the session's area at the subject's own spot, a
// folder's chip (its label ends in a slash) the Files pane there (`OpenAt`'s `side`: the pane's token with the
// subject's machine and path, whose piece `<machine>/<names…>` a checked subject gives as it is); the place a folder's
// chip adds to where the composer's sources look (`folderScope`) and what an item names across those places
// (`fileKey`); the full path of a search's entry, built so its subject checks; and the `@` path completion's reading of
// a query (whether it names a path, the folder of its step) and how a path is said (relative in the working folder,
// `~/…` in home, else full; in a path's step `~/…` only after `~/`).
// Page only (`/v1/web`'s and the mentions plugin's page types).

import type { FolderPath } from "@earendil-works/p4/v1";
import type { MentionScope, MentionWhere } from "@earendil-works/p4/v1/mentions";
import type { OpenAt } from "@earendil-works/p4/v1/web/mentions";
import { FilePane, FilesPane } from "./contract.web.ts";
import type { FileSubject } from "./file-mention.ts";

/**
 * Where a click on a mention of `subject` labelled `label` goes, in the session's area at it: a folder's (its label
 * ends in a slash) the Files pane, any other the File pane.
 */
export function fileOpenAt({ machine, path }: FileSubject, label: string): OpenAt {
	const pane = label.endsWith("/") ? FilesPane : FilePane;
	return { kind: "side", show: (side) => side.open(pane, { machine, path }) };
}

/**
 * The place a folder's chip adds (a folder's label ends in a slash, `label`): its folder on its machine, in the
 * composer's workspace; a file's chip adds none.
 */
export function folderScope(subject: FileSubject, label: string, where: MentionWhere): MentionScope | undefined {
	if (!label.endsWith("/")) return undefined;
	// A checked subject's path is a full path (`FileSubject`), as a location's folder is.
	return { workspace: where.workspace, location: { machine: subject.machine, folder: subject.path as FolderPath } };
}

/**
 * What an item names, as the scopes' items are told apart: its machine and path (a machine's id holds no whitespace,
 * `FileSubject`, so the space between them is unambiguous).
 */
export function fileKey({ machine, path }: FileSubject): string {
	return `${machine} ${path}`;
}

/** Path `relative` (a listing's: `/`-separated) in folder `folder`, as a full path: its `.` and `..` resolved. */
export function filePath(folder: string, relative: string): string {
	const names: string[] = [];
	for (const name of `${folder}/${relative}`.split("/")) {
		if (name === "" || name === ".") continue;
		if (name === "..") names.pop();
		else names.push(name);
	}
	return `/${names.join("/")}`;
}

/**
 * Whether `query` (what follows `@`) names a path, so the source completes it one folder at a time instead of searching:
 * it starts with `/`, `~/` or `../`, or holds a `/`.
 */
export function isPathQuery(query: string): boolean {
	return query.startsWith("/") || query.startsWith("~/") || query.startsWith("../") || query.includes("/");
}

/**
 * Path-shaped `query` split at its last `/`: the folder it names, full (`/…` as it is, `~/…` in `home`, any other in
 * `start`, the working folder), the start of a name after it (`prefix`), and the query up to that `/` as typed
 * (`typed`), which a folder picked continues.
 */
export function pathStep(
	query: string,
	home: string,
	start: string,
): { readonly folder: string; readonly prefix: string; readonly typed: string } {
	const cut = query.lastIndexOf("/") + 1;
	const typed = query.slice(0, cut);
	const folder = typed.startsWith("/")
		? filePath("/", typed)
		: typed.startsWith("~/")
			? filePath(home, typed.slice(2))
			: filePath(start, typed);
	return { folder, prefix: query.slice(cut), typed };
}

/**
 * How full path `path` shows and is said (`@<label>`): relative below the working folder `start`, `~/…` below `home`
 * (`~` for home itself; never when home is the root, which would say every path so, nor without one), else full. Both
 * folders are taken normalized (`/work/` and `/a/./b` as `/work` and `/a/b`).
 */
export function pathLabel(path: string, start: string | undefined, home: string | undefined): string {
	const below = (folder: string) => (folder === "/" ? path.slice(1) : path.slice(folder.length + 1));
	const inside = (folder: string) => folder === "/" || path.startsWith(`${folder}/`);
	const working = start === undefined ? undefined : filePath(start, "");
	if (working !== undefined && path !== working && inside(working)) return below(working);
	if (home === undefined) return path;
	const homeFolder = filePath(home, "");
	if (homeFolder === "/") return path;
	if (path === homeFolder) return "~";
	if (inside(homeFolder)) return `~/${below(homeFolder)}`;
	return path;
}

/**
 * How full path `path` shows in a path's step whose query was typed `typed` (up to its last `/`): as `pathLabel` says
 * it below `start`, but `~/…` only where the person typed `~/` (`@/Users/` lists `/Users/anna/`, not `~/`).
 */
export function stepLabel(path: string, typed: string, start: string, home: string): string {
	return pathLabel(path, start, typed.startsWith("~/") ? home : undefined);
}
