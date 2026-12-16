// What the location page's query asks for (`location-page.tsx`): nothing typed (the machine's home, recent folders,
// other machines), words to search the machine's folders by, or a path whose folder's subfolders are listed, the start
// of a name after its last separator narrowing them. A path is full (`/…`, `C:\…`), `~` (the machine's home), or
// holds a separator (`~/…` below the home); a relative one is read in the home too. Paths are taken apart by `/v1`'s
// rules for either system (`lastSeparator`, `appendedPath`), never split here.

import { appendedPath, fromHome, isFullPath, lastSeparator, pathParts, resolvedPath } from "@earendil-works/p4/v1";

/**
 * What a query asks: `empty`; `search`, the words; `path`, the folder it names (full), the start of a name below it
 * (`prefix`, "" for all) and the whole path typed (`path`, full: the folder itself without a prefix); `waiting`, a path
 * read in a home not known yet.
 */
export type LocationAsk =
	| { readonly kind: "empty" }
	| { readonly kind: "search"; readonly words: string }
	| { readonly kind: "path"; readonly folder: string; readonly prefix: string; readonly path: string }
	| { readonly kind: "waiting" };

/** What `query` asks on a machine whose home is `home` (`undefined` while it isn't known). */
export function locationAsk(query: string, home: string | undefined): LocationAsk {
	const typed = query.trim();
	if (typed === "") return EMPTY;
	if (!isPathQuery(typed)) return { kind: "search", words: typed };
	if (home === undefined && !isFullPath(typed)) return WAITING;
	// A home is known here unless the path is full, which reads no home.
	const within = home ?? typed;
	if (typed === "~") return { kind: "path", folder: within, prefix: "", path: within };
	const cut = lastSeparator(typed, isFullPath(typed) ? typed : within) + 1;
	const folder = typedFolder(typed.slice(0, cut), within);
	const prefix = typed.slice(cut);
	if (folder === undefined) return WAITING;
	return { kind: "path", folder, prefix, path: prefix === "" ? folder : (appendedPath(folder, prefix) ?? folder) };
}

const EMPTY: LocationAsk = { kind: "empty" };

const WAITING: LocationAsk = { kind: "waiting" };

/** Whether `query` names a path: full, from `~`, or holding a separator of either system. */
function isPathQuery(query: string): boolean {
	return query === "~" || isFullPath(query) || query.includes("/") || query.includes("\\");
}

/** The folder `upTo` (a query up to and with its last separator, or "") names, full: read in `home` unless full. */
function typedFolder(upTo: string, home: string): string | undefined {
	if (upTo === "") return home;
	if (isFullPath(upTo)) return resolvedPath(upTo, "");
	// machine-paths: a typed `~` and the separator after it, never a path's own separator.
	const below = upTo.startsWith("~/") || upTo.startsWith("~\\") ? upTo.slice(2) : upTo;
	return appendedPath(home, below);
}

/**
 * The query that lists full folder `folder`'s subfolders: as `~/…` below `home` (once known), else in full, ending in
 * the folder's separator.
 */
export function continuedQuery(folder: string, home: string | undefined): string {
	const said = (home === undefined ? undefined : fromHome(folder, home)) ?? folder;
	const separator = pathParts(folder)?.rules.system === "windows" ? "\\" : "/";
	return said.endsWith(separator) ? said : `${said}${separator}`;
}
