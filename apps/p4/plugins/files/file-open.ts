// Where a file mention goes on the page (ERNDL-710): the File pane in the session's area at the subject's own spot
// (`OpenAt`'s `side`: the pane's token with the subject's machine and path, whose piece `<machine>/<names…>` a checked
// subject gives as it is; a folder's offers the Files pane there); the full path of
// a search's entry, built so its subject checks; and the `@` path completion's reading of a query (whether it names a
// path, the folder of its step) and how a path is said (relative in the working folder, `~/…` in home, else full).
// Page only (the base bundle's `/v1/web` types).

import type { OpenAt } from "@earendil-works/p4/v1/web";
import { FilePane } from "./contract.web.ts";
import type { FileSubject } from "./file-mention.ts";

/** Where a click on a mention of `subject` goes: the File pane in the session's area, at it. */
export function fileOpenAt({ machine, path }: FileSubject): OpenAt {
	return { kind: "side", show: (side) => side.open(FilePane, { machine, path }) };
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
 * (`~` for home itself; never when home is the root, which would say every path so), else full. Both folders are taken
 * normalized (`/work/` and `/a/./b` as `/work` and `/a/b`).
 */
export function pathLabel(path: string, start: string | undefined, home: string): string {
	const below = (folder: string) => (folder === "/" ? path.slice(1) : path.slice(folder.length + 1));
	const inside = (folder: string) => folder === "/" || path.startsWith(`${folder}/`);
	const working = start === undefined ? undefined : filePath(start, "");
	const homeFolder = filePath(home, "");
	if (working !== undefined && path !== working && inside(working)) return below(working);
	if (homeFolder === "/") return path;
	if (path === homeFolder) return "~";
	if (inside(homeFolder)) return `~/${below(homeFolder)}`;
	return path;
}
