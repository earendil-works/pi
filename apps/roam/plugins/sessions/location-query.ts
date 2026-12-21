// What the location page's query asks for (`location-page.tsx`): nothing typed (the machine's home, recent folders,
// other machines), words to search the machine's folders by, or a path whose folder's subfolders are listed, the start
// of a name after its last separator narrowing them. A path is full (`/…`, `C:\…`), `~` (the machine's home), or
// holds a separator (`~/…` below the home); a relative one is read in the page's base folder (the project's folder
// while the page searches it, else the home). Paths are taken apart by `/v1`'s rules for either system
// (`lastSeparator`, `appendedPath`, `pathBelow`), never split here.

import {
	appendedPath,
	fromHome,
	isFullPath,
	lastSeparator,
	pathBelow,
	pathParts,
	resolvedPath,
} from "@earendil-works/pi-roam/v1";

/**
 * What a query asks: `empty`; `search`, the words; `path`, the folder it names (full), the start of a name below it
 * (`prefix`, "" for all) and the whole path typed (`path`, full: the folder itself without a prefix); `waiting`, a path
 * read in a home or a base not known yet.
 */
export type LocationAsk =
	| { readonly kind: "empty" }
	| { readonly kind: "search"; readonly words: string }
	| {
			readonly kind: "path";
			readonly folder: string;
			readonly prefix: string;
			readonly path: string;
			/** Whether it was typed relative, read in the base (not full, not from `~`). */
			readonly relative: boolean;
	  }
	| { readonly kind: "waiting" };

/**
 * What `query` asks on a machine whose home is `home` (`undefined` while it isn't known), a relative path read in full
 * folder `base` (the home unless given).
 */
export function locationAsk(query: string, home: string | undefined, base: string | undefined = home): LocationAsk {
	const typed = query.trim();
	if (typed === "") return EMPTY;
	if (!isPathQuery(typed)) return { kind: "search", words: typed };
	// A full path reads no folder; `~` and `~/…` read the home; any other the base.
	const full = isFullPath(typed);
	const relative = !full && !isHomeQuery(typed);
	const within = full ? typed : relative ? base : home;
	if (within === undefined) return WAITING;
	if (typed === "~") return { kind: "path", folder: within, prefix: "", path: within, relative };
	const cut = lastSeparator(typed, within) + 1;
	const folder = typedFolder(typed.slice(0, cut), within);
	const prefix = typed.slice(cut);
	if (folder === undefined) return WAITING;
	const path = prefix === "" ? folder : (appendedPath(folder, prefix) ?? folder);
	return { kind: "path", folder, prefix, path, relative };
}

const EMPTY: LocationAsk = { kind: "empty" };

const WAITING: LocationAsk = { kind: "waiting" };

/** Whether `query` names a path: full, from `~`, or holding a separator of either system. */
function isPathQuery(query: string): boolean {
	return query === "~" || isFullPath(query) || query.includes("/") || query.includes("\\");
}

/** Whether `query` names the home or a path below it: `~`, `~/…`, `~\\…`. */
function isHomeQuery(query: string): boolean {
	// machine-paths: a typed `~` and the separator after it, never a path's own separator.
	return query === "~" || query.startsWith("~/") || query.startsWith("~\\");
}

/**
 * The folder `upTo` (a query up to and with its last separator, or "") names, full: read in `within` (the home for
 * `~/…`, else the base) unless full.
 */
function typedFolder(upTo: string, within: string): string | undefined {
	if (upTo === "") return within;
	if (isFullPath(upTo)) return resolvedPath(upTo, "");
	return appendedPath(within, isHomeQuery(upTo) ? upTo.slice(2) : upTo);
}

/**
 * Full folder `folder` as the page says it: below `base` (the folder the page searches, if any) by its names there
 * (`apps/roam`), else as `~/…` below `home` (once known), else in full.
 */
export function spokenFolder(folder: string, home: string | undefined, base: string | undefined): string {
	const below = base === undefined ? undefined : pathBelow(base, folder);
	if (below !== undefined && below.length > 0) return below.join(pathParts(folder)?.rules.separator ?? "/");
	return (home === undefined ? undefined : fromHome(folder, home)) ?? folder;
}

/**
 * The query that lists full folder `folder`'s subfolders: as `spokenFolder` says it, ending in the folder's separator
 * (read back in `base`, as `locationAsk` reads a relative path).
 */
export function continuedQuery(folder: string, home: string | undefined, base: string | undefined): string {
	const said = spokenFolder(folder, home, base);
	const separator = pathParts(folder)?.rules.system === "windows" ? "\\" : "/";
	return said.endsWith(separator) ? said : `${said}${separator}`;
}
